// for checking the relay by hand: lists the models the key can use
const { forward } = require("../../_forward");

module.exports = (req, res) => forward(req, res, "/models", "GET");
