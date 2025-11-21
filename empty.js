const fs = require("fs");
const path = require("path");

// Input and output file paths
const inputFile = path.join(__dirname, "names.txt");
const outputFile = path.join(__dirname, "output.txt");

// Read file
fs.readFile(inputFile, "utf8", (err, data) => {
  if (err) {
    console.error("Error reading file:", err);
    return;
  }

  // Remove empty lines
  const cleaned = data
    .split(/\r?\n/)            // split into lines
    .filter(line => line.trim() !== "") // keep only non-empty lines
    .join("\n");

  // Write cleaned text
  fs.writeFile(outputFile, cleaned, "utf8", err => {
    if (err) {
      console.error("Error writing file:", err);
      return;
    }
    console.log("✅ Empty lines removed. Saved to output.txt");
  });
});
