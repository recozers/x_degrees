const axios = require('axios');
const { pool } = require('../config/database');

class TwitterAPIService {
  constructor() {
    this.apiKey = process.env.TWITTER_API_KEY;
    this.baseUrl = process.env.TWITTER_API_BASE_URL || 'https://twitterapi.io/api/v1';
    this.costPerCall = parseInt(process.env.API_COST_PER_CALL_CENTS || '10');
  }
  
  async getMutuals(username, limit = 100) {
    const startTime = Date.now();
    
    try {
      const response = await axios.get(`${this.baseUrl}/mutuals`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        params: {
          username: username,
          limit: Math.min(limit, parseInt(process.env.MAX_MUTUALS_PER_ACCOUNT || '100'))
        },
        timeout: 30000
      });
      
      const duration = Date.now() - startTime;
      
      await this.trackAPICost(username, 'mutuals', response.status, duration);
      
      if (response.data && response.data.mutuals) {
        const mutuals = response.data.mutuals;
        
        if (mutuals.length < parseInt(process.env.MIN_MUTUALS_THRESHOLD || '30')) {
          return { mutuals: [], skipped: true, reason: 'Below minimum threshold' };
        }
        
        return {
          mutuals: mutuals.slice(0, limit),
          totalCount: response.data.total_count || mutuals.length,
          cost: this.costPerCall
        };
      }
      
      return { mutuals: [], cost: this.costPerCall };
    } catch (error) {
      const duration = Date.now() - startTime;
      await this.trackAPICost(username, 'mutuals', error.response?.status || 500, duration);
      
      console.error(`Error fetching mutuals for ${username}:`, error.message);
      
      if (error.response?.status === 429) {
        throw new Error('Rate limit exceeded. Please try again later.');
      }
      
      if (error.response?.status === 404) {
        return { mutuals: [], notFound: true };
      }
      
      throw error;
    }
  }
  
  async getUserInfo(username) {
    try {
      const response = await axios.get(`${this.baseUrl}/user`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        params: { username },
        timeout: 10000
      });
      
      if (response.data) {
        return {
          id: response.data.id,
          username: response.data.username,
          displayName: response.data.display_name,
          profileImageUrl: response.data.profile_image_url,
          mutualCount: response.data.mutual_count || 0
        };
      }
      
      return null;
    } catch (error) {
      console.error(`Error fetching user info for ${username}:`, error.message);
      return null;
    }
  }
  
  async trackAPICost(username, endpoint, statusCode, duration) {
    try {
      const userQuery = 'SELECT id FROM users WHERE username = $1';
      const userResult = await pool.query(userQuery, [username]);
      const userId = userResult.rows[0]?.id || null;
      
      const query = `
        INSERT INTO api_costs (user_id, endpoint, cost_cents, response_time_ms, status_code)
        VALUES ($1, $2, $3, $4, $5)
      `;
      
      await pool.query(query, [
        userId,
        endpoint,
        this.costPerCall,
        duration,
        statusCode
      ]);
    } catch (error) {
      console.error('Error tracking API cost:', error);
    }
  }
  
  calculateTotalCost(apiCalls) {
    return apiCalls * this.costPerCall;
  }
}

module.exports = new TwitterAPIService();