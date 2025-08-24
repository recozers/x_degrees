const passport = require('passport');
const TwitterStrategy = require('passport-twitter-2');
const { pool } = require('./database');
require('dotenv').config();

passport.use(new TwitterStrategy({
  clientID: process.env.TWITTER_CLIENT_ID,
  clientSecret: process.env.TWITTER_CLIENT_SECRET,
  callbackURL: process.env.TWITTER_CALLBACK_URL,
  clientType: 'public',
  scope: ['tweet.read', 'users.read', 'follows.read']
},
async function(accessToken, refreshToken, profile, done) {
  try {
    const { id, username, displayName, photos } = profile;
    const profileImageUrl = photos && photos.length > 0 ? photos[0].value : null;
    
    const userQuery = `
      INSERT INTO users (twitter_id, username, display_name, profile_image_url)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (twitter_id) 
      DO UPDATE SET 
        username = EXCLUDED.username,
        display_name = EXCLUDED.display_name,
        profile_image_url = EXCLUDED.profile_image_url,
        updated_at = NOW()
      RETURNING *
    `;
    
    const userResult = await pool.query(userQuery, [id, username, displayName, profileImageUrl]);
    const user = userResult.rows[0];
    
    const sessionQuery = `
      INSERT INTO sessions (user_id, session_token, access_token, access_token_secret, expires_at)
      VALUES ($1, $2, $3, $4, NOW() + INTERVAL '24 hours')
      ON CONFLICT (user_id)
      DO UPDATE SET
        session_token = EXCLUDED.session_token,
        access_token = EXCLUDED.access_token,
        access_token_secret = EXCLUDED.access_token_secret,
        expires_at = EXCLUDED.expires_at,
        updated_at = NOW()
      RETURNING *
    `;
    
    const sessionToken = require('crypto').randomBytes(32).toString('hex');
    await pool.query(sessionQuery, [
      user.id,
      sessionToken,
      accessToken,
      refreshToken || '',
    ]);
    
    user.sessionToken = sessionToken;
    user.accessToken = accessToken;
    user.accessTokenSecret = refreshToken;
    
    return done(null, user);
  } catch (error) {
    console.error('Error in Twitter strategy:', error);
    return done(error, null);
  }
}));

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const query = `
      SELECT u.*, s.access_token, s.access_token_secret
      FROM users u
      LEFT JOIN sessions s ON u.id = s.user_id
      WHERE u.id = $1
    `;
    const result = await pool.query(query, [id]);
    
    if (result.rows.length > 0) {
      done(null, result.rows[0]);
    } else {
      done(null, false);
    }
  } catch (error) {
    done(error, false);
  }
});

module.exports = passport;