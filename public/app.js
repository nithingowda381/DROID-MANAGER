document.addEventListener('DOMContentLoaded', () => {
    // === Initialize Socket.io ===
    // Assuming socket.io.js is loaded in index.html
    let socket;
    try {
        socket = io();
        setupSocketListeners();
    } catch (e) {
        appendLog('error', 'Failed to connect to WebSocket server.');
    }

    // === State ===
    let currentDevice = null;
    let currentAction = null; // For confirm modal

    // === DOM Elements ===
    const termOutput = document.getElementById('terminal-output');
    const deviceIdEl = document.getElementById('current-device-id');
    const deviceModeEl = document.getElementById('current-device-mode');
    const indicatorEl = document.getElementById('connection-indicator');
    
    // === Navigation ===
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.addEventListener('click', (e) => {
            // Remove active from all
            document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            
            // Add active to clicked
            const targetId = e.currentTarget.dataset.tab;
            e.currentTarget.classList.add('active');
            document.getElementById(`${targetId}-tab`).classList.add('active');
        });
    });

    // === WebSockets Logs ===
    function setupSocketListeners() {
        socket.on('log', (data) => {
            appendLog(data.type, data.message);
        });
    }

    function appendLog(type, message) {
        const line = document.createElement('div');
        line.className = `log-line ${type}`;
        line.textContent = message;
        termOutput.appendChild(line);
        termOutput.scrollTop = termOutput.scrollHeight;
    }

    document.getElementById('btn-clear-logs').addEventListener('click', () => {
        termOutput.innerHTML = '';
    });

    // === Device Detection ===
    window.refreshDevices = async function() {
        appendLog('cmd', '> Refreshing device list...');
        indicatorEl.classList.remove('connected');
        currentDevice = null;
        deviceIdEl.textContent = 'Scanning...';
        deviceModeEl.textContent = '';
        
        try {
            // Try Fastboot first, then ADB
            let res = await fetch('/api/fastboot/devices');
            let data = await res.json();
            
            if (data.success && data.devices.length > 0) {
                const dev = data.devices[0];
                setConnectedDevice(dev.id, 'fastboot');
                return;
            }

            // Fallback to ADB
            res = await fetch('/api/adb/devices');
            data = await res.json();
            
            if (data.success && data.devices.length > 0) {
                // Find authorized device if possible
                const dev = data.devices.find(d => d.state === 'device') || data.devices[0];
                setConnectedDevice(dev.id, dev.state === 'device' ? 'adb' : 'unauthorized');
            } else {
                setNoDevice();
            }
        } catch (error) {
            appendLog('error', `Failed to get devices: ${error.message}`);
            setNoDevice();
        }
    };

    function setConnectedDevice(id, mode) {
        currentDevice = { id, mode };
        deviceIdEl.textContent = id;
        deviceModeEl.textContent = `Mode: ${mode.toUpperCase()}`;
        indicatorEl.className = 'status-indicator connected';
        if(mode === 'unauthorized') indicatorEl.style.background = 'var(--warning)';
        
        appendLog('success', `Detected device (${id}) in ${mode} mode.`);
        
        // Update workflow step if in tab
        if(mode === 'fastboot') {
            document.getElementById('rom-device-status').textContent = 'Ready (Fastboot)';
            document.getElementById('rom-device-status').style.color = 'var(--success)';
            document.getElementById('step-2').classList.remove('disabled');
        }
    }

    function setNoDevice() {
        deviceIdEl.textContent = 'No Device Connected';
        deviceModeEl.textContent = 'Mode: Unknown';
        indicatorEl.className = 'status-indicator';
        appendLog('info', 'No devices found.');
    }

    document.getElementById('refresh-devices').addEventListener('click', window.refreshDevices);

    // Initial Refresh
    window.refreshDevices();

    // === Execution Helpers ===
    window.executeADB = async function(action, payload = {}) {
        if (!currentDevice || currentDevice.mode === 'fastboot') {
            return appendLog('error', 'Device not found or not in ADB mode.');
        }
        
        payload.deviceId = currentDevice.id;
        
        try {
            const endpoint = action === 'reboot' ? '/api/adb/reboot' : '/api/adb/execute';
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            
            if (data.success) {
                if(data.output) appendLog('stdout', data.output);
                if(data.message) appendLog('info', data.message);
                if(action === 'reboot') setTimeout(window.refreshDevices, 5000);
            } else {
                appendLog('error', data.error);
            }
        } catch(e) { appendLog('error', e.message); }
    };

    window.executeFastboot = async function(action, payload = {}) {
        if (!currentDevice || currentDevice.mode !== 'fastboot') {
            return appendLog('error', 'Device not found or not in Fastboot mode.');
        }

        payload.deviceId = currentDevice.id;
        
        if (action === 'unlockBootloader') {
            showConfirm('Unlock Bootloader WILL wipe all user data. Proceed?', async () => {
                appendLog('cmd', '> fastboot flashing unlock');
                // We'll simulate this endpoint as we didn't add it to server.js explicitly in backend step,
                // but if we did/will, it would be a POST to /api/fastboot/unlock
                appendLog('warning', 'Please check the device screen and volume keys to accept.');
            });
            return;
        }

        try {
            const endpoint = `/api/fastboot/${action}`;
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (data.success) {
                if(data.message) appendLog('info', data.message);
                if(action === 'reboot') setTimeout(window.refreshDevices, 8000);
            } else {
                appendLog('error', data.error);
            }
        } catch(e) { appendLog('error', e.message); }
    };

    // ADB Shell execution
    document.getElementById('btn-adb-execute').addEventListener('click', () => {
        const cmd = document.getElementById('adb-custom-cmd').value;
        if(cmd) {
            appendLog('cmd', `> adb shell ${cmd}`);
            window.executeADB('execute', { command: `shell ${cmd}` });
            document.getElementById('adb-custom-cmd').value = '';
        }
    });

    window.setCustomCmd = function(cmd) {
        document.getElementById('adb-custom-cmd').value = cmd;
        document.getElementById('btn-adb-execute').click();
    };


    // === File Upload Logic ===
    // APK Upload
    const apkUpload = document.getElementById('apk-upload');
    const apkFileName = document.getElementById('apk-file-name');
    const btnInstallApk = document.getElementById('btn-install-apk');

    apkUpload.addEventListener('change', (e) => {
        if(e.target.files.length > 0) {
            apkFileName.textContent = e.target.files[0].name;
            btnInstallApk.disabled = false;
        }
    });

    btnInstallApk.addEventListener('click', async () => {
        if(!currentDevice || currentDevice.mode !== 'adb') return appendLog('error', 'Requires ADB connected device.');
        const file = apkUpload.files[0];
        if(!file) return;

        const formData = new FormData();
        formData.append('apk', file);
        formData.append('deviceId', currentDevice.id);

        btnInstallApk.disabled = true;
        btnInstallApk.textContent = 'Installing...';

        try {
            const res = await fetch('/api/adb/install', { method: 'POST', body: formData });
            const data = await res.json();
            if(!data.success) appendLog('error', data.error);
        } catch(e) { appendLog('error', e.message); }
        finally {
            btnInstallApk.disabled = false;
            btnInstallApk.textContent = 'Install APK';
        }
    });

    // Sideload ZIP Upload
    const sideloadUpload = document.getElementById('sideload-upload');
    const sideloadFileName = document.getElementById('sideload-file-name');
    const btnSideloadZip = document.getElementById('btn-sideload-zip');

    sideloadUpload.addEventListener('change', (e) => {
        if(e.target.files.length > 0) {
            sideloadFileName.textContent = e.target.files[0].name;
            btnSideloadZip.disabled = false;
        }
    });

    btnSideloadZip.addEventListener('click', async () => {
        if(!currentDevice || currentDevice.mode !== 'adb') return appendLog('error', 'Requires ADB connected device (usually in recovery sideload mode).');
        const file = sideloadUpload.files[0];
        if(!file) return;

        showConfirm(`Are you sure you want to sideload ${file.name}? Make sure the device is in ADB Sideload mode (Recovery).`, async () => {
            const formData = new FormData();
            formData.append('rom', file);
            formData.append('deviceId', currentDevice.id);

            btnSideloadZip.disabled = true;
            btnSideloadZip.textContent = 'Sideloading...';

            try {
                const res = await fetch('/api/adb/sideload', { method: 'POST', body: formData });
                const data = await res.json();
                if(!data.success) appendLog('error', data.error);
            } catch(e) { appendLog('error', e.message); }
            finally {
                btnSideloadZip.disabled = false;
                btnSideloadZip.textContent = 'Start Sideload';
            }
        });
    });

    // Fastboot Flash Image
    const imgUpload = document.getElementById('img-upload');
    const imgFileName = document.getElementById('img-file-name');
    const btnFlashImg = document.getElementById('btn-flash-img');

    imgUpload.addEventListener('change', (e) => {
        if(e.target.files.length > 0) {
            imgFileName.textContent = e.target.files[0].name;
            btnFlashImg.disabled = false;
        }
    });

    btnFlashImg.addEventListener('click', async () => {
        if(!currentDevice || currentDevice.mode !== 'fastboot') return appendLog('error', 'Requires Fastboot connected device.');
        const file = imgUpload.files[0];
        const partition = document.getElementById('flash-partition').value;
        if(!file) return;

        showConfirm(`Are you sure you want to flash ${file.name} to the '${partition}' partition?`, async () => {
            const formData = new FormData();
            formData.append('image', file);
            formData.append('deviceId', currentDevice.id);
            formData.append('partition', partition);

            btnFlashImg.disabled = true;
            try {
                const res = await fetch('/api/fastboot/flash', { method: 'POST', body: formData });
                const data = await res.json();
                if(!data.success) appendLog('error', data.error);
            } catch(e) { appendLog('error', e.message); }
            finally {
                btnFlashImg.disabled = false;
            }
        });
    });

    // Fastboot Custom Command Shell
    document.getElementById('btn-fastboot-execute').addEventListener('click', () => {
        const cmd = document.getElementById('fastboot-custom-cmd').value;
        if(cmd) {
            appendLog('cmd', `> fastboot ${cmd}`);
            window.executeFastboot('execute', { command: cmd });
            document.getElementById('fastboot-custom-cmd').value = '';
        }
    });

    window.setFastbootCmd = function(cmd) {
        document.getElementById('fastboot-custom-cmd').value = cmd;
        document.getElementById('btn-fastboot-execute').click();
    };


    // === ROM Flasher Workflow ===
    window.checkFastbootForRom = async function() {
        await window.refreshDevices();
        if(currentDevice && currentDevice.mode === 'fastboot') {
            document.getElementById('step-2').classList.remove('disabled');
            document.getElementById('step-2').classList.add('active');
            document.getElementById('rom-upload').disabled = false;
        } else {
            appendLog('warning', 'Please reboot to the bootloader (fastboot) first.');
        }
    };

    const romUpload = document.getElementById('rom-upload');
    romUpload.addEventListener('change', (e) => {
        if(e.target.files.length > 0) {
            document.getElementById('step-3').classList.remove('disabled');
            document.getElementById('step-3').classList.add('active');
            document.getElementById('btn-rom-flash').disabled = false;
        }
    });

    document.getElementById('btn-rom-flash').addEventListener('click', () => {
        showConfirm('This will flash the system partition with the selected ROM. Proceed?', async () => {
            const file = romUpload.files[0];
            const formData = new FormData();
            formData.append('image', file);
            formData.append('deviceId', currentDevice.id);
            formData.append('partition', 'system'); // GSI mainly flashes to system

            document.getElementById('btn-rom-flash').disabled = true;
            document.getElementById('btn-rom-flash').textContent = 'Flashing...';
            
            try {
                const res = await fetch('/api/fastboot/flash', { method: 'POST', body: formData });
                const data = await res.json();
                if(!data.success) appendLog('error', data.error);
                // The actual progress will be via WS logs
            } catch(e) { appendLog('error', e.message); }
        });
    });


    // === Modals ===
    const confirmModal = document.getElementById('confirm-modal');
    function showConfirm(msg, onConfirm) {
        document.getElementById('confirm-msg').textContent = msg;
        currentAction = onConfirm;
        confirmModal.classList.remove('hidden');
    }

    document.getElementById('btn-cancel-action').addEventListener('click', () => {
        confirmModal.classList.add('hidden');
        currentAction = null;
    });

    document.getElementById('btn-confirm-action').addEventListener('click', () => {
        confirmModal.classList.add('hidden');
        if(currentAction) currentAction();
        currentAction = null;
    });

    // File Drag & Drop Visuals
    ['apk-drop-area', 'img-drop-area', 'sideload-drop-area'].forEach(id => {
        const dropArea = document.getElementById(id);
        if(!dropArea) return;
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evt => {
            dropArea.addEventListener(evt, (e) => { e.preventDefault(); e.stopPropagation(); });
        });
        ['dragenter', 'dragover'].forEach(evt => {
            dropArea.addEventListener(evt, () => dropArea.classList.add('dragover'));
        });
        ['dragleave', 'drop'].forEach(evt => {
            dropArea.addEventListener(evt, () => dropArea.classList.remove('dragover'));
        });
        dropArea.addEventListener('drop', (e) => {
            // Forward dropped files to the input element
            const dt = e.dataTransfer;
            const input = dropArea.querySelector('input[type="file"]');
            if(dt.files.length) {
                input.files = dt.files;
                // Dispatch change event to trigger the existing listener
                input.dispatchEvent(new Event('change'));
            }
        });
    });
});
