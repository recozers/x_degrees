-- Create database if not exists
-- CREATE DATABASE mutual_path_finder;

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  twitter_id VARCHAR(50) UNIQUE NOT NULL,
  username VARCHAR(50) UNIQUE NOT NULL,
  display_name VARCHAR(100),
  profile_image_url TEXT,
  mutual_count INTEGER DEFAULT 0,
  last_fetched TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Create index on username for faster lookups
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_twitter_id ON users(twitter_id);

-- Mutuals table (stores cached mutual relationships)
CREATE TABLE IF NOT EXISTS mutuals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  mutual_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  cached_at TIMESTAMP DEFAULT NOW(),
  expires_at TIMESTAMP,
  UNIQUE(user_id, mutual_id)
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_mutuals_user_id ON mutuals(user_id);
CREATE INDEX IF NOT EXISTS idx_mutuals_mutual_id ON mutuals(mutual_id);
CREATE INDEX IF NOT EXISTS idx_mutuals_expires_at ON mutuals(expires_at);

-- Searches table (tracks all searches performed)
CREATE TABLE IF NOT EXISTS searches (
  id SERIAL PRIMARY KEY,
  authenticated_user_id INTEGER REFERENCES users(id),
  authenticated_username VARCHAR(50) NOT NULL,
  target_username VARCHAR(50) NOT NULL,
  path_found JSONB,
  degrees_of_separation INTEGER,
  api_calls_made INTEGER DEFAULT 0,
  cache_hits INTEGER DEFAULT 0,
  cost_cents INTEGER DEFAULT 0,
  duration_ms INTEGER,
  search_status VARCHAR(20) DEFAULT 'pending', -- pending, completed, failed, timeout
  error_message TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Create indexes for search history
CREATE INDEX IF NOT EXISTS idx_searches_authenticated_user_id ON searches(authenticated_user_id);
CREATE INDEX IF NOT EXISTS idx_searches_target_username ON searches(target_username);
CREATE INDEX IF NOT EXISTS idx_searches_created_at ON searches(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_searches_status ON searches(search_status);

-- API costs tracking table
CREATE TABLE IF NOT EXISTS api_costs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  endpoint VARCHAR(100),
  cost_cents INTEGER,
  response_time_ms INTEGER,
  status_code INTEGER,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Create index for cost analysis
CREATE INDEX IF NOT EXISTS idx_api_costs_user_id ON api_costs(user_id);
CREATE INDEX IF NOT EXISTS idx_api_costs_created_at ON api_costs(created_at DESC);

-- Sessions table for user authentication
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  session_token VARCHAR(255) UNIQUE NOT NULL,
  refresh_token VARCHAR(255) UNIQUE,
  access_token TEXT,
  access_token_secret TEXT,
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Create indexes for session management
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_session_token ON sessions(session_token);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers for updated_at
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_sessions_updated_at BEFORE UPDATE ON sessions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();