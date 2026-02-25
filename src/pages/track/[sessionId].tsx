import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { initSocket } from '../../lib/socket';
import { getDistanceInMeters } from '../../lib/geo';
import type { LocationUpdate } from '../../lib/types';

export default function Track() {
    const router = useRouter();
    const { sessionId } = router.query;
    const [isTracking, setIsTracking] = useState(false);
    const [status, setStatus] = useState('Idle');
    const [location, setLocation] = useState<LocationUpdate | null>(null);

    const watchIdRef = useRef<number | null>(null);
    const lastSentRef = useRef<LocationUpdate | null>(null);

    useEffect(() => {
        return () => {
            if (watchIdRef.current !== null) {
                navigator.geolocation.clearWatch(watchIdRef.current);
            }
        };
    }, []);

    const startTracking = () => {
        if (!sessionId || typeof sessionId !== 'string') return;
        if (!navigator.geolocation) {
            setStatus('Error: Geolocation is not supported by your browser');
            return;
        }

        setStatus('Waiting for GPS permission...');
        setIsTracking(true);

        const socket = initSocket();

        watchIdRef.current = navigator.geolocation.watchPosition(
            (position) => {
                setStatus('Tracking active');
                const { latitude, longitude, accuracy } = position.coords;
                const now = Date.now();

                const newLoc: LocationUpdate = {
                    sessionId,
                    lat: latitude,
                    lon: longitude,
                    acc: accuracy,
                    ts: now
                };

                let shouldSend = false;
                const last = lastSentRef.current;

                if (!last) {
                    shouldSend = true;
                } else {
                    const timePassed = now - last.ts >= 1000;
                    if (timePassed) {
                        const distance = getDistanceInMeters(last.lat, last.lon, latitude, longitude);
                        const accuracyImproved = accuracy < last.acc;
                        if (distance > 2 || accuracyImproved) {
                            shouldSend = true;
                        }
                    }
                }

                if (shouldSend) {
                    socket.emit('location:update', newLoc);
                    lastSentRef.current = newLoc;
                }

                setLocation(newLoc);
            },
            (error) => {
                setIsTracking(false);
                switch (error.code) {
                    case error.PERMISSION_DENIED:
                        setStatus('Error: Permission denied');
                        break;
                    case error.POSITION_UNAVAILABLE:
                        setStatus('Error: GPS unavailable');
                        break;
                    case error.TIMEOUT:
                        setStatus('Error: Timeout');
                        break;
                    default:
                        setStatus(`Error: ${error.message}`);
                }
            },
            {
                enableHighAccuracy: true,
                maximumAge: 0,
                timeout: 10000
            }
        );
    };

    const stopTracking = () => {
        if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
        }
        setIsTracking(false);
        setStatus('Tracking stopped');
    };

    return (
        <div style={{ padding: '20px', fontFamily: 'sans-serif', maxWidth: '400px', margin: '0 auto' }}>
            <h2>Tracking Session: {sessionId}</h2>

            <div style={{ marginBottom: '20px', padding: '10px', background: isTracking ? '#e6fffa' : '#f0f0f0', borderRadius: '8px' }}>
                <strong>Status:</strong> {status}
            </div>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '30px' }}>
                {!isTracking ? (
                    <button
                        onClick={startTracking}
                        disabled={!sessionId}
                        style={{ flex: 1, padding: '15px', background: '#10b981', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.1rem', cursor: sessionId ? 'pointer' : 'not-allowed' }}
                    >
                        Start Tracking
                    </button>
                ) : (
                    <button
                        onClick={stopTracking}
                        style={{ flex: 1, padding: '15px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.1rem', cursor: 'pointer' }}
                    >
                        Stop Tracking
                    </button>
                )}
            </div>

            {location && (
                <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <h3 style={{ marginTop: 0 }}>Current Data</h3>
                    <p><strong>Lat:</strong> {location.lat.toFixed(6)}</p>
                    <p><strong>Lon:</strong> {location.lon.toFixed(6)}</p>
                    <p><strong>Accuracy:</strong> ~{Math.round(location.acc)} meters</p>
                    <p><strong>Last Update:</strong> {new Date(location.ts).toLocaleTimeString()}</p>
                </div>
            )}
        </div>
    );
}
