const WebSocket = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path')
const { resolve } = require('path');
require('dotenv').config();

const pathToUsers = './fukrey_members.json';
const outputPath = './processed_users.json'; // New file to store processed users
let sequence = 2;
let club_code = 9915360;
let ini = 0
let messageBuffer = '';
let usersArray = loadFromJSON()
let allNames = userNames();
let i = 1;
let nameIndex = 0;
let processedUsers = []; // Array to store processed user data

function loadFromJSON() {
    if (!fs.existsSync(pathToUsers)) {
        return [];
    }

    try {
        const fileContent = fs.readFileSync(pathToUsers, 'utf8');
        const data = JSON.parse(fileContent);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        return [];
    }
}

function userNames() {
    try {
        const fullPath = path.resolve("output.txt");
        const data = fs.readFileSync(fullPath, 'utf-8');
        const names = data.split('\n').map(name => name.trim()).filter(name => name.length > 0);
        return names;
    } catch (error) {
        console.error('Error reading the file:', error.message);
    }
}

function saveProcessedUser(ep, key, assignedName) {
    const userData = {
        key: ep,
        ep: key,
        name: assignedName
    };
    
    processedUsers.push(userData);
    
    try {
        fs.writeFileSync(outputPath, JSON.stringify(processedUsers, null, 2));
        console.log(`Saved user data: ${assignedName} - Total processed: ${processedUsers.length}`);
    } catch (error) {
        console.error('Error saving processed user:', error.message);
    }
}

function connectWebSocket(name, ep, key, ui, gc, snuid, idx, jty) {
    const url = 'ws://ws.ls.superkinglabs.com/ws';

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

    ws.on('open', () => {
        sendMessages(ws);
    });

    ws.on('message', (data) => {
        try {
            const jsonMessage = JSON.parse(decodeBase64Message(data))
            if (jsonMessage.RH === "JO") {
                ini++
                const assignedName = allNames[nameIndex];
                const changeName = `{"RH":"us","PU":"EP","PY":"{\\"UN\\":\\"${assignedName}\\"}"}`
                sendWebSocketMessage(ws, changeName);
                const avchange = `{"RH":"us","PU":"EP","PY":"{\\"AV\\":\\"100015852581827\\"}"}`
                sendWebSocketMessage(ws, avchange);
                
                // Save the user data after executing avchange
                saveProcessedUser(ep, key, assignedName);
                
                nameIndex++
                ws.close()
            }
        } catch (err) {
            console.error("Error decoding Base64 message:", err);
        }
    });

    ws.on('error', (error) => {
        console.log(error)
    });

    ws.on('close', (code, reason) => {
    });

    function sendWebSocketMessage(ws, message) {
        if (ws.readyState === WebSocket.OPEN) {
            const base64Message = Buffer.from(message, 'utf8').toString('base64');
            ws.send(base64Message);
        } else {
        }
    }

    function sendMessages(ws) {
        const message1 = `{"RH":"jo","PU":"","PY":"{\\"KEY\\":\\"${key}\\",\\"EP\\":\\"${ep}\\"}","EN":true}`;

        sendWebSocketMessage(ws, message1);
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

    function sendMessage(tempMsg) {
        sendWebSocketMessage(ws, JSON.stringify({
            RH: "CBC",
            PU: "CM",
            PY: JSON.stringify({
                CID: `${club_code}`,
                MG: `${tempMsg}`
            }),
            SQ: sequence,
            EN: false
        }))
    }
}

async function connectWithDelay(usersArray) {
    for (const user of usersArray) {
        if (user) {
            connectWebSocket(user.name, user.ep, user.key, user.ui, user.gc, user.snuid, 1, 1);
            await new Promise(resolve => setTimeout(resolve, 1000)); // 1000ms delay
        }
    }
}

connectWithDelay(usersArray);