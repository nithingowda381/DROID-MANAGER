const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const multer = require('multer');

const adbModule = require('./src/adb');
const fastbootModule = require('./src/fastboot');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Configure multer for file uploads (e.g., APKs, ROMs)
// Store in a temporary 'uploads' directory
const upload = multer({ dest: 'uploads/' });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// API Routes

// --- ADB Routes ---
app.get('/api/adb/devices', async (req, res) => {
    try {
        const devices = await adbModule.getDevices();
        res.json({ success: true, devices });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/adb/reboot', async (req, res) => {
    const { deviceId, mode } = req.body; // mode: 'system', 'bootloader', 'recovery'
    try {
        await adbModule.reboot(deviceId, mode);
        res.json({ success: true, message: `Rebooting ${deviceId} to ${mode || 'system'}` });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Using executeCommand helper for generic ADB calls
app.post('/api/adb/execute', async (req, res) => {
    const { deviceId, command } = req.body; // command e.g., 'shell ls -l'
    try {
        const output = await adbModule.executeCommand(deviceId, command);
        res.json({ success: true, output });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/adb/install', upload.single('apk'), async (req, res) => {
    const { deviceId } = req.body;
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, error: 'No APK file provided' });
    
    try {
        // Send a response immediately, the actual output is streamed via WebSockets
        res.json({ success: true, message: 'Installation started. Check logs.' });
        await adbModule.installApk(deviceId, file.path, io);
    } catch (error) {
         // Optionally handle error if it fails before spawning
         console.error('ADB Install error:', error);
    }
});

app.post('/api/adb/sideload', upload.single('rom'), async (req, res) => {
    const { deviceId } = req.body;
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, error: 'No ZIP/ROM file provided' });
    
    try {
        // Send a response immediately, the actual output is streamed via WebSockets
        res.json({ success: true, message: 'Sideload started. Check logs.' });
        await adbModule.sideload(deviceId, file.path, io);
    } catch (error) {
         console.error('ADB Sideload error:', error);
    }
});


// --- Fastboot Routes ---
app.get('/api/fastboot/devices', async (req, res) => {
    try {
        const devices = await fastbootModule.getDevices();
        res.json({ success: true, devices });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/fastboot/reboot', async (req, res) => {
    const { deviceId } = req.body;
    try {
        await fastbootModule.reboot(deviceId);
        res.json({ success: true, message: `Rebooting ${deviceId} from fastboot` });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/fastboot/flash', upload.single('image'), async (req, res) => {
    const { deviceId, partition } = req.body;
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, error: 'No image file provided' });
    
    try {
        res.json({ success: true, message: `Flashing ${partition} started. Check logs.` });
        await fastbootModule.flashImage(deviceId, partition, file.path, io);
    } catch (error) {
         console.error('Fastboot Flash error:', error);
    }
});

// Using executeCommand helper for generic Fastboot calls
app.post('/api/fastboot/execute', async (req, res) => {
    const { deviceId, command } = req.body; // command e.g., 'getvar all'
    try {
        const output = await fastbootModule.executeCommand(deviceId, command);
        res.json({ success: true, output });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// WebSocket connection for real-time logs
io.on('connection', (socket) => {
    console.log('Client connected for logs');
    socket.emit('log', { type: 'info', message: 'Connected to ADB/Fastboot Server' });
    
    socket.on('disconnect', () => {
        console.log('Client disconnected');
    });
});

server.listen(PORT, () => {
    console.log(`ADB Web Tool server running on http://localhost:${PORT}`);
});
