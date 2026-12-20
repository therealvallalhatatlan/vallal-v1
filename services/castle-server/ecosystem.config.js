const os = require("os");

module.exports = {
  apps: [{
    name: "vallalhatatlan-castle-server",
    script: "build/index.js",
    instances: os.cpus().length,
    exec_mode: "fork",
    watch: false,
    time: true,
    wait_ready: true,
  }],
};
