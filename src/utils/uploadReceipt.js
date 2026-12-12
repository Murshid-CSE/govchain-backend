const jwt = require('jsonwebtoken');
const { createHmac } = require('node:crypto');

function signingKey() {
  return createHmac('sha256', process.env.JWT_SECRET).update('govchain/upload/v1').digest();
}

function issueReceipt(userId, file) {
  return jwt.sign({ file }, signingKey(), {
    algorithm: 'HS256', audience: 'issue-attachment', subject: userId, expiresIn: '1h',
  });
}

function readReceipt(token, userId) {
  try {
    const { file } = jwt.verify(token, signingKey(), {
      algorithms: ['HS256'], audience: 'issue-attachment', subject: userId,
    });
    return file;
  } catch {
    const error = new Error('Please upload the attachment again.');
    error.statusCode = 400;
    throw error;
  }
}

module.exports = { issueReceipt, readReceipt };
