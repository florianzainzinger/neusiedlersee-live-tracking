import { createServer } from 'http';
import next from 'next';
import { Server as SocketIOServer } from 'socket.io';

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = 3000;
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

interface Location {
    sessionId: string;
    lat: number;
    lon: number;
    acc: number;
    ts: number;
}

app.prepare().then(() => {
    const server = createServer(async (req, res) => {
        try {
            await handle(req, res);
        } catch (err) {
            console.error('Error occurred handling', req.url, err);
            res.statusCode = 500;
            res.end('internal server error');
        }
    });

    const io = new SocketIOServer(server, {
        connectionStateRecovery: {},
        maxHttpBufferSize: 1e4, // 10KB max payload
    });

    const latestLocations = new Map<string, Location>();
    const trails = new Map<string, Location[]>();

    // Per-socket rate limiting: max 2 location updates per second
    const RATE_LIMIT_MS = 500;

    io.on('connection', (socket) => {
        let lastUpdateTs = 0;

        socket.on('viewer:join', (payload: unknown) => {
            if (!payload || typeof payload !== 'object') return;
            const { sessionId } = payload as { sessionId?: string };
            if (!sessionId || typeof sessionId !== 'string') return;

            const room = `session:${sessionId}`;
            socket.join(room);

            const latest = latestLocations.get(sessionId);
            const trail = trails.get(sessionId) || [];

            if (latest) {
                socket.emit('location:update', latest);
            }
            if (trail.length > 0) {
                socket.emit('location:trail', trail);
            }
        });

        socket.on('location:update', (payload: unknown) => {
            // Rate limit
            const now = Date.now();
            if (now - lastUpdateTs < RATE_LIMIT_MS) return;
            lastUpdateTs = now;

            if (!payload || typeof payload !== 'object') return;
            const { sessionId, lat, lon, acc, ts } = payload as Record<string, unknown>;

            // Validate types
            if (!sessionId || typeof sessionId !== 'string') return;
            if (typeof lat !== 'number' || typeof lon !== 'number') return;
            if (typeof acc !== 'number' || typeof ts !== 'number') return;
            if (isNaN(lat) || isNaN(lon) || isNaN(acc) || isNaN(ts)) return;

            // Validate coordinate ranges
            if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
            if (acc < 0 || acc > 10000) return;

            const location: Location = { sessionId, lat, lon, acc, ts };

            // Store latest
            latestLocations.set(sessionId, location);

            // Append to trail
            if (!trails.has(sessionId)) {
                trails.set(sessionId, []);
            }
            const trail = trails.get(sessionId)!;
            trail.push(location);
            if (trail.length > 2000) {
                trail.shift(); // Keep max 2000 points
            }

            // Broadcast to room
            const room = `session:${sessionId}`;
            io.to(room).emit('location:update', location);
        });
    });

    server.once('error', (err) => {
        console.error(err);
        process.exit(1);
    });

    server.listen(port, () => {
        console.log(`> Ready on http://${hostname}:${port}`);
    });
});
