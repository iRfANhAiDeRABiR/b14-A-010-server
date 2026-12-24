// Isolated test defaults — never points at any external or production MongoDB Atlas cluster
process.env.NODE_ENV = 'test';
process.env.PORT = '5000';
process.env.CLIENT_URL = 'http://localhost:3000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/caresync_test_isolated';
