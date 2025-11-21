const fs = require('fs');
const path = require('path');

// File paths
const inputFilePath = './bots.txt';
const outputFilePath = './fresh_stock.json';
let counter = 1;

let messageBuffer = '';

function isCompleteBase64(base64String) {
  try {
    const jsonString = Buffer.from(base64String, 'base64').toString('utf-8');
    JSON.parse(jsonString);
    return jsonString;
  } catch (err) {
    if (messageBuffer === '') {
      const jsonString = Buffer.from(base64String, 'base64').toString('utf-8');
      messageBuffer = jsonString;
      return false;
    } else {
      try {
        const jsonString = Buffer.from(base64String, 'base64').toString('utf-8');
        messageBuffer += jsonString;
        const validatedJSON = JSON.parse(messageBuffer);
        messageBuffer = '';
        return JSON.stringify(validatedJSON);
      } catch (err) {
        return false;
      }
    }
  }
}

function decodeBase64Message(base64Input) {
  try {
    const decoded = isCompleteBase64(base64Input);
    return decoded !== false ? decoded : '{}';
  } catch (err) {
    return '{}';
  }
}

const processFile = () => {
  try {
    const lines = fs.readFileSync(inputFilePath, 'utf8').split('\n').filter(Boolean);

    // Load existing output file if present
    let existingData = [];
    if (fs.existsSync(outputFilePath)) {
      const raw = fs.readFileSync(outputFilePath, 'utf8');
      existingData = JSON.parse(raw);
      if (!Array.isArray(existingData)) {
        throw new Error('The output JSON file must be an array.');
      }
    }

    lines.forEach((line, index) => {
      try {
        const decodedString = decodeBase64Message(line.trim());
        const inputData = JSON.parse(decodedString);

        if (!inputData.PY) {
          console.warn(`Line ${index + 1}: Missing PY field. Skipping.`);
          return;
        }

        const parsedPY = JSON.parse(inputData.PY);

        existingData.push({
          key: parsedPY.KEY,
          ep: parsedPY.EP,
          name: `Bot-${counter}`
        });
        counter++
        console.log(`Line ${index + 1}: Successfully processed.`);
      } catch (err) {
        console.error(`Line ${index + 1}: Error processing line - ${err.message}`);
      }
    });

    // Save updated file
    fs.writeFileSync(outputFilePath, JSON.stringify(existingData, null, 2), 'utf8');
    console.log('All data processed and saved to members_rescraped.json.');
  } catch (err) {
    console.error('Fatal error:', err.message);
  }
};

processFile();
