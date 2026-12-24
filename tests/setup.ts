// Isolated test defaults — never points at any external or production MongoDB Atlas cluster
process.env.NODE_ENV = 'test';
process.env.PORT = '5000';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/caresync_test_isolated';
process.env.JWT_SECRET = 'caresync-isolated-test-signing-key-32chars-minimum';
process.env.JWT_EXPIRES_IN = '7d';
process.env.AUTH_COOKIE_NAME = 'caresync_access';
process.env.AUTH_COOKIE_MAX_AGE_DAYS = '7';
