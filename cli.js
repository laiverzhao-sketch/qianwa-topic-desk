const { runCommand } = require("./commands");

const text = process.argv.slice(2).join(" ").trim();
if (!text) {
  console.log("用法：node cli.js 收集");
  process.exit(1);
}

runCommand(text, "cli")
  .then((result) => {
    console.log(result.reply);
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
