const { pool } = require('../config/database');
const twitterApi = require('./twitterApi');
const cacheService = require('./cacheService');
const Queue = require('bull');

const searchQueue = new Queue('search-queue', {
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379
  }
});

class SearchService {
  constructor() {
    this.maxDepth = parseInt(process.env.MAX_SEARCH_DEPTH || '3');
    this.searchTimeout = parseInt(process.env.SEARCH_TIMEOUT_SECONDS || '60') * 1000;
    this.maxMutualsPerAccount = parseInt(process.env.MAX_MUTUALS_PER_ACCOUNT || '100');
    this.maxCostDollars = parseFloat(process.env.MAX_COST_PER_SEARCH_DOLLARS || '1');
  }
  
  async findPathToUser(authenticatedUsername, targetUsername, searchId) {
    const startTime = Date.now();
    let apiCalls = 0;
    let cacheHits = 0;
    let totalCostCents = 0;
    
    try {
      await this.updateSearchStatus(searchId, 'in_progress');
      
      if (authenticatedUsername === targetUsername) {
        const result = {
          path: [authenticatedUsername],
          degrees: 0,
          apiCalls: 0,
          cacheHits: 0,
          cost: 0
        };
        await this.completeSearch(searchId, result, startTime);
        return result;
      }
      
      const queue = [{
        user: authenticatedUsername,
        path: [authenticatedUsername],
        depth: 0
      }];
      
      const visited = new Set([authenticatedUsername.toLowerCase()]);
      
      while (queue.length > 0) {
        if (Date.now() - startTime > this.searchTimeout) {
          throw new Error('Search timeout exceeded');
        }
        
        if (totalCostCents >= this.maxCostDollars * 100) {
          throw new Error(`Search cost exceeded maximum of $${this.maxCostDollars}`);
        }
        
        const { user, path, depth } = queue.shift();
        
        if (depth >= this.maxDepth) {
          continue;
        }
        
        let mutuals = await cacheService.getCachedMutuals(user);
        
        if (mutuals) {
          cacheHits++;
        } else {
          const apiResult = await twitterApi.getMutuals(user, this.maxMutualsPerAccount);
          
          if (apiResult.skipped) {
            console.log(`Skipping ${user}: ${apiResult.reason}`);
            continue;
          }
          
          if (apiResult.notFound) {
            console.log(`User ${user} not found`);
            continue;
          }
          
          mutuals = apiResult.mutuals;
          apiCalls++;
          totalCostCents += apiResult.cost || 0;
          
          if (mutuals.length > 0) {
            await cacheService.setCachedMutuals(user, mutuals);
          }
        }
        
        const normalizedMutuals = mutuals.map(m => 
          (typeof m === 'string' ? m : m.username).toLowerCase()
        );
        
        if (normalizedMutuals.includes(targetUsername.toLowerCase())) {
          const result = {
            path: [...path, targetUsername],
            degrees: depth + 1,
            apiCalls,
            cacheHits,
            cost: totalCostCents
          };
          
          await this.completeSearch(searchId, result, startTime);
          return result;
        }
        
        for (const mutual of mutuals) {
          const mutualUsername = typeof mutual === 'string' ? mutual : mutual.username;
          const normalizedMutual = mutualUsername.toLowerCase();
          
          if (!visited.has(normalizedMutual)) {
            visited.add(normalizedMutual);
            queue.push({
              user: mutualUsername,
              path: [...path, mutualUsername],
              depth: depth + 1
            });
          }
        }
        
        await this.updateSearchProgress(searchId, {
          currentDepth: depth,
          nodesExplored: visited.size,
          apiCalls,
          cacheHits,
          currentCost: totalCostCents
        });
      }
      
      const result = {
        path: null,
        degrees: -1,
        apiCalls,
        cacheHits,
        cost: totalCostCents,
        message: 'No connection found within search limits'
      };
      
      await this.completeSearch(searchId, result, startTime);
      return result;
      
    } catch (error) {
      await this.failSearch(searchId, error.message, {
        apiCalls,
        cacheHits,
        cost: totalCostCents,
        duration: Date.now() - startTime
      });
      throw error;
    }
  }
  
  async createSearch(authenticatedUserId, authenticatedUsername, targetUsername) {
    const query = `
      INSERT INTO searches (
        authenticated_user_id,
        authenticated_username,
        target_username,
        search_status
      )
      VALUES ($1, $2, $3, 'pending')
      RETURNING id
    `;
    
    const result = await pool.query(query, [
      authenticatedUserId,
      authenticatedUsername,
      targetUsername
    ]);
    
    return result.rows[0].id;
  }
  
  async updateSearchStatus(searchId, status) {
    await pool.query(
      'UPDATE searches SET search_status = $1 WHERE id = $2',
      [status, searchId]
    );
  }
  
  async updateSearchProgress(searchId, progress) {
    const query = `
      UPDATE searches 
      SET 
        api_calls_made = $1,
        cache_hits = $2,
        cost_cents = $3
      WHERE id = $4
    `;
    
    await pool.query(query, [
      progress.apiCalls,
      progress.cacheHits,
      progress.currentCost,
      searchId
    ]);
  }
  
  async completeSearch(searchId, result, startTime) {
    const query = `
      UPDATE searches 
      SET 
        path_found = $1,
        degrees_of_separation = $2,
        api_calls_made = $3,
        cache_hits = $4,
        cost_cents = $5,
        duration_ms = $6,
        search_status = 'completed'
      WHERE id = $7
    `;
    
    await pool.query(query, [
      JSON.stringify(result.path),
      result.degrees,
      result.apiCalls,
      result.cacheHits,
      result.cost,
      Date.now() - startTime,
      searchId
    ]);
  }
  
  async failSearch(searchId, errorMessage, stats) {
    const query = `
      UPDATE searches 
      SET 
        search_status = 'failed',
        error_message = $1,
        api_calls_made = $2,
        cache_hits = $3,
        cost_cents = $4,
        duration_ms = $5
      WHERE id = $6
    `;
    
    await pool.query(query, [
      errorMessage,
      stats.apiCalls,
      stats.cacheHits,
      stats.cost,
      stats.duration,
      searchId
    ]);
  }
  
  async getSearchHistory(userId, limit = 10) {
    const query = `
      SELECT 
        id,
        target_username,
        path_found,
        degrees_of_separation,
        api_calls_made,
        cache_hits,
        cost_cents,
        duration_ms,
        search_status,
        created_at
      FROM searches
      WHERE authenticated_user_id = $1
      ORDER BY created_at DESC
      LIMIT $2
    `;
    
    const result = await pool.query(query, [userId, limit]);
    return result.rows;
  }
  
  async getSearchStats() {
    const query = `
      SELECT 
        COUNT(*) as total_searches,
        COUNT(CASE WHEN search_status = 'completed' THEN 1 END) as successful_searches,
        AVG(degrees_of_separation) FILTER (WHERE degrees_of_separation > 0) as avg_degrees,
        AVG(api_calls_made) as avg_api_calls,
        AVG(cache_hits) as avg_cache_hits,
        AVG(cost_cents) as avg_cost_cents,
        AVG(duration_ms) as avg_duration_ms,
        SUM(cost_cents) as total_cost_cents
      FROM searches
      WHERE created_at > NOW() - INTERVAL '24 hours'
    `;
    
    const result = await pool.query(query);
    return result.rows[0];
  }
}

module.exports = new SearchService();