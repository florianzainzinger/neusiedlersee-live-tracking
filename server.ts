import { createServer } from 'http';
import { parse } from 'url';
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
            const parsedUrl = parse(req.url!, true);
            await handle(req, res, parsedUrl);
        } catch (err) {
            console.error('Error occurred handling', req.url, err);
            res.statusCode = 500;
            res.end('internal server error');
        }
    });

    const io = new SocketIOServer(server);

    const latestLocations = new Map<string, Location>();
    const trails = new Map<string, Location[]>();

    io.on('connection', (socket) => {
        socket.on('viewer:join', (payload: { sessionId: string }) => {
            const { sessionId } = payload;
            if (!sessionId) return;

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

        socket.on('location:update', (payload: Location) => {
            const { sessionId, lat, lon, acc, ts } = payload;

            // Validate values
            if (!sessionId || typeof lat !== 'number' || typeof lon !== 'number') return;
            if (typeof acc !== 'number' || typeof ts !== 'number') return;
            if (isNaN(lat) || isNaN(lon) || isNaN(acc) || isNaN(ts)) return;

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
