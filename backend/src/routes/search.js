const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const searchService = require('../services/searchService');
const { pool } = require('../config/database');

router.post('/find-path', authenticateToken, async (req, res) => {
  try {
    const { targetUsername } = req.body;
    const authenticatedUser = req.user;
    
    if (!targetUsername) {
      return res.status(400).json({ error: 'Target username is required' });
    }
    
    const cleanTargetUsername = targetUsername.replace('@', '').trim();
    
    const searchId = await searchService.createSearch(
      authenticatedUser.id,
      authenticatedUser.username,
      cleanTargetUsername
    );
    
    res.json({
      searchId,
      message: 'Search started',
      status: 'pending'
    });
    
    searchService.findPathToUser(
      authenticatedUser.username,
      cleanTargetUsername,
      searchId
    ).catch(error => {
      console.error('Background search error:', error);
    });
    
  } catch (error) {
    console.error('Search initiation error:', error);
    res.status(500).json({ error: 'Failed to initiate search' });
  }
});

router.get('/status/:searchId', authenticateToken, async (req, res) => {
  try {
    const { searchId } = req.params;
    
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
        error_message,
        created_at
      FROM searches
      WHERE id = $1 AND authenticated_user_id = $2
    `;
    
    const result = await pool.query(query, [searchId, req.user.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Search not found' });
    }
    
    const search = result.rows[0];
    
    if (search.path_found && search.search_status === 'completed') {
      const pathWithDetails = await enrichPathWithUserDetails(search.path_found);
      search.path_details = pathWithDetails;
    }
    
    res.json(search);
  } catch (error) {
    console.error('Status check error:', error);
    res.status(500).json({ error: 'Failed to get search status' });
  }
});

router.get('/history', authenticateToken, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const history = await searchService.getSearchHistory(req.user.id, limit);
    
    res.json({ searches: history });
  } catch (error) {
    console.error('History retrieval error:', error);
    res.status(500).json({ error: 'Failed to get search history' });
  }
});

router.get('/stats', authenticateToken, async (req, res) => {
  try {
    const stats = await searchService.getSearchStats();
    const cacheStats = await require('../services/cacheService').getCacheStats();
    
    res.json({
      searchStats: stats,
      cacheStats: cacheStats
    });
  } catch (error) {
    console.error('Stats retrieval error:', error);
    res.status(500).json({ error: 'Failed to get statistics' });
  }
});

async function enrichPathWithUserDetails(pathArray) {
  try {
    const path = JSON.parse(pathArray);
    const enrichedPath = [];
    
    for (const username of path) {
      const query = `
        SELECT username, display_name, profile_image_url
        FROM users
        WHERE username = $1
      `;
      
      const result = await pool.query(query, [username]);
      
      if (result.rows.length > 0) {
        enrichedPath.push(result.rows[0]);
      } else {
        enrichedPath.push({
          username,
          display_name: username,
          profile_image_url: null
        });
      }
    }
    
    return enrichedPath;
  } catch (error) {
    console.error('Path enrichment error:', error);
    return pathArray;
  }
}

module.exports = router;