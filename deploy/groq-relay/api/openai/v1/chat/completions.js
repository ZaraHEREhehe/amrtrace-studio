const { forward } = require("../../../_forward");

module.exports = (req, res) => forward(req, res, "/chat/completions", "POST");
