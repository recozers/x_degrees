const { redisClient, pool } = require('../config/database');

class CacheService {
  constructor() {
    this.ttlHours = parseInt(process.env.CACHE_TTL_HOURS || '24');
    this.ttlSeconds = this.ttlHours * 3600;
  }
  
  async getCachedMutuals(username) {
    try {
      const cacheKey = `mutuals:${username}`;
      const cached = await redisClient.get(cacheKey);
      
      if (cached) {
        console.log(`Cache hit for ${username}`);
        return JSON.parse(cached);
      }
      
      const query = `
        SELECT u2.username, u2.display_name, u2.profile_image_url, u2.twitter_id
        FROM mutuals m
        JOIN users u1 ON m.user_id = u1.id
        JOIN users u2 ON m.mutual_id = u2.id
        WHERE u1.username = $1 AND m.expires_at > NOW()
      `;
      
      const result = await pool.query(query, [username]);
      
      if (result.rows.length > 0) {
        console.log(`Database cache hit for ${username}`);
        const mutuals = result.rows.map(row => ({
          username: row.username,
          displayName: row.display_name,
          profileImageUrl: row.profile_image_url,
          twitterId: row.twitter_id
        }));
        
        await redisClient.set(cacheKey, JSON.stringify(mutuals), {
          EX: 3600
        });
        
        return mutuals;
      }
      
      return null;
    } catch (error) {
      console.error('Cache retrieval error:', error);
      return null;
    }
  }
  
  async setCachedMutuals(username, mutuals) {
    try {
      const cacheKey = `mutuals:${username}`;
      
      await redisClient.set(cacheKey, JSON.stringify(mutuals), {
        EX: this.ttlSeconds
      });
      
      const userQuery = 'SELECT id FROM users WHERE username = $1';
      const userResult = await pool.query(userQuery, [username]);
      
      if (userResult.rows.length === 0) {
        const insertUserQuery = `
          INSERT INTO users (username, twitter_id, display_name)
          VALUES ($1, $2, $3)
          ON CONFLICT (username) DO UPDATE SET updated_at = NOW()
          RETURNING id
        `;
        const newUserResult = await pool.query(insertUserQuery, [
          username,
          username,
          username
        ]);
        userResult.rows[0] = newUserResult.rows[0];
      }
      
      const userId = userResult.rows[0].id;
      
      for (const mutual of mutuals) {
        const mutualUserQuery = `
          INSERT INTO users (username, twitter_id, display_name, profile_image_url)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (username) DO UPDATE SET
            display_name = EXCLUDED.display_name,
            profile_image_url = EXCLUDED.profile_image_url,
            updated_at = NOW()
          RETURNING id
        `;
        
        const mutualResult = await pool.query(mutualUserQuery, [
          mutual.username || mutual,
          mutual.twitterId || mutual.username || mutual,
          mutual.displayName || mutual.username || mutual,
          mutual.profileImageUrl || null
        ]);
        
        const mutualId = mutualResult.rows[0].id;
        
        const insertMutualQuery = `
          INSERT INTO mutuals (user_id, mutual_id, expires_at)
          VALUES ($1, $2, NOW() + INTERVAL '${this.ttlHours} hours')
          ON CONFLICT (user_id, mutual_id) DO UPDATE SET
            cached_at = NOW(),
            expires_at = NOW() + INTERVAL '${this.ttlHours} hours'
        `;
        
        await pool.query(insertMutualQuery, [userId, mutualId]);
      }
      
      await pool.query(
        'UPDATE users SET last_fetched = NOW(), mutual_count = $2 WHERE id = $1',
        [userId, mutuals.length]
      );
      
      console.log(`Cached ${mutuals.length} mutuals for ${username}`);
    } catch (error) {
      console.error('Cache storage error:', error);
    }
  }
  
  async isCached(username) {
    try {
      const cacheKey = `mutuals:${username}`;
      const exists = await redisClient.exists(cacheKey);
      
      if (exists) {
        return true;
      }
      
      const query = `
        SELECT COUNT(*) as count
        FROM mutuals m
        JOIN users u ON m.user_id = u.id
        WHERE u.username = $1 AND m.expires_at > NOW()
      `;
      
      const result = await pool.query(query, [username]);
      return parseInt(result.rows[0].count) > 0;
    } catch (error) {
      console.error('Cache check error:', error);
      return false;
    }
  }
  
  async cleanupExpiredCache() {
    try {
      const query = 'DELETE FROM mutuals WHERE expires_at < NOW()';
      const result = await pool.query(query);
      console.log(`Cleaned up ${result.rowCount} expired cache entries`);
    } catch (error) {
      console.error('Cache cleanup error:', error);
    }
  }
  
  async getCacheStats() {
    try {
      const stats = await pool.query(`
        SELECT 
          COUNT(DISTINCT user_id) as cached_users,
          COUNT(*) as total_relationships,
          AVG(EXTRACT(EPOCH FROM (expires_at - NOW()))/3600)::int as avg_ttl_hours
        FROM mutuals
        WHERE expires_at > NOW()
      `);
      
      return stats.rows[0];
    } catch (error) {
      console.error('Error getting cache stats:', error);
      return null;
    }
  }
}

module.exports = new CacheService();