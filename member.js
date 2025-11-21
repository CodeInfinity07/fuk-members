const WebSocket = require('ws');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config();

const pathToUsers = './non_members.json';
let club_code = 2341357;
let usersArray = loadFromJSON()
let messageBuffer = ''
let connectedBots = []; // Track all connected bots

function getAbuse(arr) {
    if (!Array.isArray(arr) || arr.length === 0) {
        throw new Error("Input must be a non-empty array.");
    }
    const randomIndex = Math.floor(Math.random() * arr.length);
    return arr[randomIndex];
}

function getWish(arr) {
    if (!Array.isArray(arr) || arr.length === 0) {
        throw new Error("Input must be a non-empty array.");
    }
    const randomIndex = Math.floor(Math.random() * arr.length);
    return arr[randomIndex];
}

function emoji() {
    const numEmojis = Math.floor(Math.random() * 10) + 1; // Random number between 1 and 10
    const message = '💃'.repeat(numEmojis); // Repeat the emoji
    return message;
}

function loadFromJSON() {
    if (!fs.existsSync(pathToUsers)) {
        console.log("⚠️ File not found. Returning an empty array.");
        return [];
    }

    try {
        const fileContent = fs.readFileSync(pathToUsers, 'utf8');
        const data = JSON.parse(fileContent);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("❌ Error parsing JSON:", error);
        return [];
    }
}

function connectWebSocket(name, key, ep, ui, gc, snuid, idx, jty) {
    const url = 'ws://ws.ls.superkinglabs.com/ws';
    let sequence = 2; // Each connection has its own sequence starting from 2
    let messageInterval = null;

    const options = {
        headers: {
            'Host': 'ws.ls.superkinglabs.com',
            'Upgrade': 'websocket',
            'Connection': 'Upgrade',
            'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
            'Sec-WebSocket-Version': '13',
            'Accept': '*/*',
            'Origin': 'http://ls.superkinglabs.com'
        }
    };

    const ws = new WebSocket(url, options);

    // Bot data object to track this connection
    const botData = {
        name: name,
        ws: ws,
        sequence: sequence,
        interval: null
    };

    ws.on('open', () => {
        console.log(`✅ Connected as ${name}`);
        sendInitialMessages(ws);
        
        // Start the message sending interval after connection is established
        startMessageInterval(ws, name);
        
        // Add to connected bots list
        connectedBots.push(botData);
    });

    ws.on('message', (data) => {
        try {
            const jsonMessage = JSON.parse(decodeBase64Message(data))
            console.log(`📨 ${name}:`, jsonMessage)
        } catch (err) {
            console.error(`❌ Error parsing message for ${name}:`, err.message);
        }
    });

    ws.on('error', (error) => {
        console.error(`❌ WebSocket error for ${name}:`, error.message);
        clearMessageInterval();
    });

    ws.on('close', (code, reason) => {
        console.warn(`⚠️ ${name} WebSocket closed (Code: ${code}, Reason: ${reason})`);
        clearMessageInterval();
        // Remove from connected bots list
        const index = connectedBots.findIndex(bot => bot.name === name);
        if (index > -1) {
            connectedBots.splice(index, 1);
        }
    });

    function sendWebSocketMessage(ws, message) {
        if (ws.readyState === WebSocket.OPEN) {
            const base64Message = Buffer.from(message, 'utf8').toString('base64');
            ws.send(base64Message);
        } else {
            console.error(`❌ WebSocket not open. Failed to send message for ${name}`);
        }
    }

    function sendInitialMessages(ws) {
        const message1 = `{"RH":"jo","PU":"","PY":"{\\"KEY\\":\\"${key}\\",\\"EP\\":\\"${ep}\\"}","EN":true}`;
        const message2 = JSON.stringify({
            RH: "CBC",
            PU: "CJ",
            PY: JSON.stringify({
              PI: {
                UI: `${ui}`,
                GC: `${gc}`,
                NM: `${name}`,
                snuid: `${snuid}`,
                IDX: `${idx}`,
                JTY: `${jty}`
              },
              CID: `${club_code}`
            })
          });

        sendWebSocketMessage(ws, message1);
        sendWebSocketMessage(ws, message2);
    }

    function startMessageInterval(ws, name) {
        messageInterval = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
                const message = JSON.stringify({
                    RH: "CBC",
                    PU: "CMS",
                    PY: JSON.stringify({
                        CID: `${club_code}`
                    })
                });

                sendWebSocketMessage(ws, message);

            } else {
                console.warn(`⚠️ ${name} WebSocket not open, stopping message interval`);
                clearMessageInterval();
            }
        }, 3000); // Send message every 3 seconds

        botData.interval = messageInterval;
    }

    function clearMessageInterval() {
        if (messageInterval) {
            clearInterval(messageInterval);
            messageInterval = null;
        }
    }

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
            }
            else {
                try {
                    const jsonString = Buffer.from(base64String, 'base64').toString('utf-8');
                    messageBuffer += jsonString
                    const validatedJSON = JSON.parse(messageBuffer);
                    messageBuffer = ''
                    return JSON.stringify(validatedJSON);
                }
                catch (err) {
                    return false
                }
            }
        }
    }

    function decodeBase64Message(frame) {
        const lengthByte = frame[1] & 127; // Extract payload length (without mask bit)
        let payloadOffset = 2;

        if (lengthByte === 126) {
            payloadOffset = 4;
        } else if (lengthByte === 127) {
            payloadOffset = 10;
        }

        const payload = frame.slice(payloadOffset);
        let checkLoad = ''
        if (payload.toString().startsWith("ey")) {
            checkLoad = isCompleteBase64(payload.toString())
        } else {
            checkLoad = isCompleteBase64(frame.toString())
        }
        if (checkLoad !== false) {
            return checkLoad;
        }
        else {
            return `{}`
        }
    }
}

async function connectAllBots(usersArray) {
    console.log(`🚀 Starting to connect ${usersArray.length} bots...`);
    
    for (let i = 0; i < usersArray.length; i++) {
        const user = usersArray[i];
        console.log(`🔗 Connecting bot ${i + 1}/${usersArray.length}: ${user.name}`);
        
        connectWebSocket(user.name, user.ep, user.key, user.ui, user.gc, user.snuid, 1, 1);
        
        // Wait 500ms before connecting the next bot
        if (i < usersArray.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }
    
    console.log(`✅ All ${usersArray.length} bots connection attempts completed!`);
    console.log(`📊 Connected bots will send messages every 3 seconds`);
}

// Function to get status of all connected bots
function getConnectedBotsStatus() {
    console.log(`📊 Connected Bots Status: ${connectedBots.length}/${usersArray.length}`);
    connectedBots.forEach(bot => {
        console.log(`  - ${bot.name}: Sequence ${bot.sequence}`);
    });
}

// Optional: Add a status checker every 30 seconds
setInterval(() => {
    getConnectedBotsStatus();
}, 30000);

// Start the bot connections
connectAllBots(usersArray);