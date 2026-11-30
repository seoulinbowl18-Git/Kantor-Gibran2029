'use strict';
const { send, isLoggedIn } = require('./_lib');

module.exports = (req, res) => send(res, 200, { masuk: isLoggedIn(req) });
