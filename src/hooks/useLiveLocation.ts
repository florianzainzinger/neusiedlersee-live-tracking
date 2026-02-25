import { useState, useEffect, useRef } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";

export interface LocationData {
    lat: number;
    lon: number;
    accuracy: number;
    timestamp: number;
}

export interface UseLiveLocationResult {
    location: LocationData | null;
    locationHistory: LocationData[];
    loading: boolean;
    error: Error | null;
    isOffline: boolean;
}

export function useLiveLocation(deviceId: string): UseLiveLocationResult {
    const [location, setLocation] = useState<LocationData | null>(null);
    const [locationHistory, setLocationHistory] = useState<LocationData[]>([]);
    const historyRef = useRef<LocationData[]>([]);
    const lastProcessedTimestampRef = useRef<number>(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<Error | null>(null);
    const [isOffline, setIsOffline] = useState(typeof window !== 'undefined' ? !navigator.onLine : false);

    useEffect(() => {
        const handleOnline = () => setIsOffline(false);
        const handleOffline = () => setIsOffline(true);

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, []);

    useEffect(() => {
        if (!deviceId) {
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);

        const docRef = doc(db, "dev_locations", deviceId);

        const unsubscribe = onSnapshot(
            docRef,
            (snapshot) => {
                if (snapshot.exists()) {
                    const data = snapshot.data();
                    const newLoc: LocationData = {
                        lat: data.lat,
                        lon: data.lon,
                        accuracy: data.accuracy || 0,
                        timestamp: data.timestamp || Date.now()
                    };

                    // 1. Reject inaccurate GPS (>100m)
                    if (newLoc.accuracy > 100) {
                        console.log("[GPS] REJECTED accuracy:", newLoc.accuracy);
                        setLoading(false);
                        return;
                    }

                    // 2. Require a NEW timestamp
                    if (newLoc.timestamp === lastProcessedTimestampRef.current) {
                        setLoading(false);
                        return;
                    }

                    // --- Accepted ---
                    lastProcessedTimestampRef.current = newLoc.timestamp;

                    console.log("[GPS ACCEPTED]", newLoc.timestamp, "lat:", newLoc.lat.toFixed(6), "lon:", newLoc.lon.toFixed(6));

                    const prev = historyRef.current;
                    const newHistory = [...prev, newLoc].slice(-500);
                    historyRef.current = newHistory;
                    setLocationHistory(newHistory);
                    setLocation(newLoc);
                    setError(null);
                } else {
                    setLocation(null);
                }
                setLoading(false);
            },
            (err) => {
                console.error("Firestore Error:", err);
                setError(err);
                setLoading(false);
            }
        );

        return () => unsubscribe();
    }, [deviceId]);

    return { location, locationHistory, loading, error, isOffline };
}
