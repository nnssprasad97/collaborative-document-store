const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key-for-dev';

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token == null) {
    return res.status(401).json({ error: 'Unauthorized: No token provided' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Forbidden: Invalid token' });
    }
    
    req.user = user;
    next();
  });
}

function generateDummyToken(userPayload) {
  return jwt.sign(userPayload, JWT_SECRET, { expiresIn: '1h' });
}

module.exports = {
  authenticateToken,
  generateDummyToken
};
