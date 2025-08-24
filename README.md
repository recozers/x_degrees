# Mutual Path Finder

A web application that finds the shortest path of mutual connections from the logged-in user to any target X (Twitter) account using BFS algorithm with smart caching.

## Features

- **X OAuth Authentication**: Secure login with X (Twitter) account
- **Smart BFS Search**: Single-direction breadth-first search with intelligent constraints
- **Efficient Caching**: 24-hour cache for mutual relationships to reduce API calls
- **Cost Tracking**: Transparent cost tracking with maximum $1 per search limit
- **Search History**: Track all your searches and their results
- **Analytics Dashboard**: View statistics about searches, cache performance, and costs

## Tech Stack

### Backend
- Node.js with Express
- PostgreSQL for data storage
- Redis for session caching
- Passport.js for X OAuth
- Bull for queue management

### Frontend
- React with TypeScript
- Tailwind CSS for styling
- React Router for navigation
- Axios for API calls

## Prerequisites

- Node.js (v14 or higher)
- PostgreSQL
- Redis
- X Developer Account with OAuth 2.0 app
- TwitterAPI.io account (or similar third-party X data service)

## Setup Instructions

### 1. Clone the repository
```bash
git clone <repository-url>
cd mutual-path-finder
```

### 2. Setup Backend

#### Install dependencies
```bash
cd backend
npm install
```

#### Configure environment variables
```bash
cp .env.example .env
```

Edit `.env` with your credentials:
- X OAuth credentials (TWITTER_CLIENT_ID, TWITTER_CLIENT_SECRET)
- Database URL (PostgreSQL)
- Redis URL
- TwitterAPI.io API key
- Session and JWT secrets

#### Setup PostgreSQL database
```bash
# Create database
createdb mutual_path_finder

# Run the schema
psql -d mutual_path_finder -f src/models/schema.sql
```

#### Start the backend server
```bash
npm run dev  # Development mode with nodemon
# or
npm start    # Production mode
```

### 3. Setup Frontend

#### Install dependencies
```bash
cd ../frontend
npm install
```

#### Configure environment variables
Create a `.env` file:
```
REACT_APP_API_URL=http://localhost:5000
```

#### Start the frontend
```bash
npm start
```

The application will be available at `http://localhost:3000`

## Algorithm Details

### Search Constraints
- **Single-direction BFS** from authenticated user to target
- **Maximum 100 mutuals** per account (truncated if more)
- **Minimum 30 mutuals** per account (skipped if less)
- **Maximum search depth**: 3 degrees of separation
- **60-second timeout** per search
- **Maximum cost**: $1.00 per search

### Caching Strategy
- Mutual relationships cached for 24 hours
- Redis for fast in-memory caching
- PostgreSQL for persistent cache storage
- Automatic cache cleanup for expired entries

## API Endpoints

### Authentication
- `GET /auth/twitter` - Initiate X OAuth flow
- `GET /auth/twitter/callback` - OAuth callback
- `POST /auth/logout` - Logout user
- `GET /auth/me` - Get current user info

### Search
- `POST /api/search/find-path` - Start a new search
- `GET /api/search/status/:searchId` - Get search status
- `GET /api/search/history` - Get search history
- `GET /api/search/stats` - Get statistics

## Cost Optimization

The application implements several strategies to minimize API costs:

1. **Smart Caching**: 24-hour cache reduces repeated API calls
2. **Mutual Threshold**: Skip accounts with < 30 mutuals
3. **Truncation**: Limit to 100 mutuals per account
4. **Early Termination**: Stop search when target is found
5. **Cost Limit**: Maximum $1 per search enforced

## Database Schema

### Users Table
- Stores X user profiles
- Tracks mutual counts and last fetch times

### Mutuals Table
- Caches mutual relationships
- Includes expiration timestamps

### Searches Table
- Records all search attempts
- Tracks paths, costs, and performance metrics

### API Costs Table
- Monitors API usage and costs
- Helps optimize caching strategy

## Development

### Running Tests
```bash
# Backend tests
cd backend
npm test

# Frontend tests
cd frontend
npm test
```

### Building for Production
```bash
# Frontend build
cd frontend
npm run build
```

## Deployment

### Environment Variables for Production
- Set `NODE_ENV=production`
- Use secure session and JWT secrets
- Configure production database URLs
- Set appropriate CORS origins

### Recommended Platforms
- **Backend**: Railway, Heroku, or AWS EC2
- **Database**: PostgreSQL on Railway or AWS RDS
- **Redis**: Redis Cloud or AWS ElastiCache
- **Frontend**: Vercel or Netlify

## Performance Metrics

After 100 searches, the system should achieve:
- Average cost per search: < $1
- Cache hit rate: > 90%
- Response time: < 30 seconds for most searches
- Success rate: Depends on network connectivity

## Troubleshooting

### Common Issues

1. **OAuth Error**: Check X app credentials and callback URL
2. **Database Connection**: Verify PostgreSQL is running and credentials are correct
3. **Redis Connection**: Ensure Redis server is running
4. **API Rate Limits**: TwitterAPI.io rate limits may affect search performance

## License

MIT

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.