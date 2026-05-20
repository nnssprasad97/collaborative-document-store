const express = require('express');
const { generateDummyToken } = require('../middleware/auth');

const router = express.Router();

// Dummy endpoint to generate a token for testing
router.post('/token', (req, res) => {
  const { id, name, email } = req.body;
  
  if (!id || !name || !email) {
    return res.status(400).json({ error: 'Please provide id, name, and email' });
  }

  const token = generateDummyToken({ id, name, email });
  res.json({ token });
});

module.exports = router;
