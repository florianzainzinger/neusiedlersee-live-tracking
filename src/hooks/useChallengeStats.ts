import { useMemo, useEffect, useRef } from 'react';
import { LocationData } from './useLiveLocation';
import { ChallengeData } from './useChallenge';
import { LocationPoint, getRouteProgress, calculateTrackDistanceKm, getDistanceInMeters, prefetchRoute, getFixedStartDistanceKm, getRouteSegmentsAtDistance } from '../lib/geo';
import { normalizeToMs } from '../lib/normalizeTs';
import { toDateSafe, formatClockTime } from '../lib/time';
import { challengeConfig } from '../lib/challengeConfig';
import { useRouteLine } from './useRouteReady';

/**
 * Frozen state returned when done or aborted.
 * All values are captured at the moment of freeze and never update again.
 */
interface FrozenState {
    distanceKm: number;
    remainingKm: number;
    completedSegment: any;
    remainingSegment: any;
    avgSpeedKmh: number;
    paceString: string;
    etaString: string;
    elapsedMs: number;
    isStarted: boolean;
    trackpointKmSeries: { tsMs: number; distanceKm: number }[];
}

export function useChallengeStats(
    challenge: ChallengeData,
    location: LocationData | null,
    trackpoints: LocationPoint[],
    nowMs: number | null
) {
    useEffect(() => {
        prefetchRoute(challengeConfig.routeGeoJsonUrl);
    }, []);

    const routeLine = useRouteLine();

    const startDistRef = useRef<number | null>(null);
    const lastValidDistanceRef = useRef(0);
    const lastValidSegmentsRef = useRef<{ completed: any; remaining: any }>({ completed: null, remaining: null });
    const frozenRef = useRef<FrozenState | null>(null);
    const trackpointSeriesRef = useRef<{ tsMs: number; distanceKm: number }[]>([]);
    const lastProcessedTrackIndexRef = useRef(-1);

    // Load startDistance from Firestore
    useEffect(() => {
        if (challenge.startDistance !== null && challenge.startDistance !== undefined) {
            if (startDistRef.current === null) {
                startDistRef.current = challenge.startDistance;
            }
        }
    }, [challenge.startDistance]);

    // Compute from FIXED_START
    useEffect(() => {
        if (challenge.started && startDistRef.current === null) {
            const fixedDist = getFixedStartDistanceKm();
            if (fixedDist !== null) {
                startDistRef.current = fixedDist;
            }
        }
    }, [challenge.started]);

    // Reset ALL state when challenge stops
    useEffect(() => {
        if (!challenge.started) {
            startDistRef.current = null;
            lastValidDistanceRef.current = 0;
            lastValidSegmentsRef.current = { completed: null, remaining: null };
            frozenRef.current = null;
            trackpointSeriesRef.current = [];
            lastProcessedTrackIndexRef.current = -1;
        }
    }, [challenge.started]);

    return useMemo(() => {
        const isFinalState = challenge.done || challenge.aborted;

        if (!challenge.started) {
            frozenRef.current = null;
        }

        if (isFinalState && frozenRef.current) {
            return {
                ...frozenRef.current,
                completedSegment: frozenRef.current.completedSegment || lastValidSegmentsRef.current.completed,
                remainingSegment: frozenRef.current.remainingSegment || lastValidSegmentsRef.current.remaining
            };
        }

        let distanceKm = 0;
        let remainingKm = challengeConfig.plannedDistanceKm;
        let completedSegment: any = null;
        let remainingSegment: any = null;
        let avgSpeedKmh = 0;

        const startDate = toDateSafe(challenge.startTime);
        const startMs = startDate ? startDate.getTime() : null;

        if (challenge.started && startMs) {
            // Filter to trackpoints with valid timestamps >= startMs
            const relevantHistory = trackpoints.filter(p => {
                const ms = normalizeToMs(p.timestamp);
                return ms !== null && ms >= startMs;
            });

            // Integrate live location if it's not already in trackpoints
            const locMs = location ? normalizeToMs(location.timestamp) : null;
            if (location && locMs !== null && locMs >= startMs) {
                const lastPt = relevantHistory.length > 0 ? relevantHistory[relevantHistory.length - 1] : null;
                const lastPtMs = lastPt ? normalizeToMs(lastPt.timestamp) : null;
                if (lastPtMs === null || locMs > lastPtMs + 2000) {
                    relevantHistory.push({ lat: location.lat, lon: location.lon, timestamp: location.timestamp, accuracy: location.accuracy });
                }
            }

            if (relevantHistory.length === 0) {
                return {
                    distanceKm: 0,
                    remainingKm: challengeConfig.plannedDistanceKm,
                    avgSpeedKmh: 0,
                    paceString: "—",
                    elapsedMs: (nowMs ? Math.max(0, nowMs - startMs) : 0),
                    etaString: "Warte auf GPS…",
                    isStarted: true,
                    completedSegment: null,
                    remainingSegment: null,
                    trackpointKmSeries: []
                };
            }

            if (startDistRef.current === null) {
                const fixedDist = getFixedStartDistanceKm();
                if (fixedDist !== null) {
                    startDistRef.current = fixedDist;
                }
            }

            const startDistanceKm = startDistRef.current;

            if (startDistanceKm !== null) {
                // Iteratively process new trackpoints to build trackpointKmSeries & compute stateful distance
                const currentProcessedIndex = lastProcessedTrackIndexRef.current;

                for (let i = currentProcessedIndex + 1; i < relevantHistory.length; i++) {
                    const pt = relevantHistory[i];
                    const entryTsMs = normalizeToMs(pt.timestamp);

                    // Hard assert: skip any entry with invalid timestamp
                    if (entryTsMs === null || entryTsMs <= 0 || !Number.isFinite(entryTsMs) || entryTsMs < 1e12 || entryTsMs > 2e12) {
                        console.warn("INVALID tsMs in series — SKIPPING", { index: i, rawTimestamp: pt.timestamp, entryTsMs });
                        lastProcessedTrackIndexRef.current = i;
                        continue;
                    }

                    // DEBUG: raw trackpoint input
                    console.log("---- TRACKPOINT RECEIVED ----");
                    console.log("tsMs:", entryTsMs);
                    console.log("lat:", pt.lat);
                    console.log("lon:", pt.lon);
                    console.log("Last valid BEFORE:", lastValidDistanceRef.current);

                    const progress = getRouteProgress(pt.lat, pt.lon);

                    let ptDistanceKm: number;

                    if (progress) {
                        console.log("Projected distance:", progress.distanceKm);
                        ptDistanceKm = Math.max(0, progress.distanceKm - startDistanceKm);
                        lastValidDistanceRef.current = progress.distanceKm;
                        lastValidSegmentsRef.current = {
                            completed: progress.completedSegment,
                            remaining: progress.remainingSegment
                        };
                        console.log("Last valid AFTER:", lastValidDistanceRef.current);
                    } else {
                        // Off-route: Use last valid distance
                        console.log("Off-route detected: getRouteProgress returned null");
                        ptDistanceKm = Math.max(0, lastValidDistanceRef.current - startDistanceKm);
                    }

                    console.log("series entry tsMs:", entryTsMs, "distanceKm:", ptDistanceKm);
                    console.log("----------------------------");

                    trackpointSeriesRef.current.push({
                        tsMs: entryTsMs,
                        distanceKm: ptDistanceKm
                    });
                    lastProcessedTrackIndexRef.current = i;
                }

                // Final state is based on the LAST processed point
                distanceKm = Math.max(0, lastValidDistanceRef.current - startDistanceKm);
                remainingKm = Math.max(0, challengeConfig.plannedDistanceKm - distanceKm);
                completedSegment = distanceKm > 0.005 ? lastValidSegmentsRef.current.completed : null;
                remainingSegment = lastValidSegmentsRef.current.remaining;
            }
        }

        // Use finalDistance from Firestore if available (done state)
        if (challenge.done && challenge.finalDistance) {
            distanceKm = challenge.finalDistance;
            remainingKm = Math.max(0, challengeConfig.plannedDistanceKm - distanceKm);
        }

        // For done/aborted: compute finalDistanceKm from trackpoint series if regular processing didn't produce it
        if (isFinalState && distanceKm === 0 && trackpointSeriesRef.current.length > 0) {
            // Use the last trackpoint's distance as final
            const series = trackpointSeriesRef.current;
            distanceKm = series[series.length - 1].distanceKm;
            remainingKm = Math.max(0, challengeConfig.plannedDistanceKm - distanceKm);
        }

        // ALWAYS use lastValidSegmentsRef as fallback — segments must never be null if we've ever computed them
        if (!completedSegment && lastValidSegmentsRef.current.completed) {
            completedSegment = lastValidSegmentsRef.current.completed;
        }
        if (!remainingSegment && lastValidSegmentsRef.current.remaining) {
            remainingSegment = lastValidSegmentsRef.current.remaining;
        }

        // DETERMINISTIC SEGMENT RECONSTRUCTION:
        // If segments are STILL null (e.g. opened /live after challenge ended), reconstruct from distance
        // But ONLY if we actually have the route line loaded
        if (!completedSegment && distanceKm > 0.005 && routeLine) {
            const startDist = startDistRef.current ?? 0;
            const absoluteDistKm = startDist + distanceKm;
            const reconstructed = getRouteSegmentsAtDistance(absoluteDistKm);
            if (reconstructed) {
                completedSegment = reconstructed.completed;
                remainingSegment = reconstructed.remaining;
                console.log("RECONSTRUCTED segments at", absoluteDistKm.toFixed(2), "km");
            }
        }

        // Failsafe: if no route line, ensure segments are null
        if (!routeLine) {
            completedSegment = null;
            remainingSegment = null;
        }

        // Elapsed time — FREEZE at finishedAt if done/aborted
        let elapsedMs = 0;
        if (challenge.started && startMs) {
            if (isFinalState && challenge.finishedAt) {
                // Freeze timer at finish time
                const finishedDate = toDateSafe(challenge.finishedAt);
                if (finishedDate) {
                    elapsedMs = Math.max(0, finishedDate.getTime() - startMs);
                } else if (nowMs) {
                    elapsedMs = Math.max(0, nowMs - startMs);
                }
            } else if (nowMs) {
                elapsedMs = Math.max(0, nowMs - startMs);
            }
        }

        const elapsedHours = elapsedMs / 3600000;
        const elapsedSeconds = elapsedMs / 1000;

        // Average speed after 60s
        if (challenge.started && elapsedSeconds >= 60 && distanceKm > 0) {
            avgSpeedKmh = distanceKm / elapsedHours;
        }

        // Pace
        let paceString = "—";
        if (avgSpeedKmh > 0) {
            const paceMinPerKm = 60 / avgSpeedKmh;
            const paceMins = Math.floor(paceMinPerKm);
            const paceSecs = Math.round((paceMinPerKm - paceMins) * 60);
            paceString = `${paceMins}:${paceSecs.toString().padStart(2, '0')} /km`;
        }

        // ETA
        let etaString = "wird berechnet…";

        if (challenge.done && !challenge.aborted) {
            etaString = "🎉 Im Ziel!";
        } else if (challenge.aborted) {
            etaString = "⚠️ Abgebrochen";
        } else if (distanceKm >= challengeConfig.finishDistanceKm) {
            etaString = "🎉 Im Ziel!";
        } else if (!challenge.started) {
            etaString = "Wartet auf Start...";
        } else if (remainingKm <= 0 && distanceKm > 0) {
            etaString = "Im Ziel!";
        } else if (distanceKm < 0.02) {
            etaString = "ETA nach ersten Metern";
        } else if (avgSpeedKmh > 0 && nowMs) {
            const remainingHours = remainingKm / avgSpeedKmh;
            const targetTime = new Date(nowMs + remainingHours * 3600000);
            const remainingMins = Math.round(remainingHours * 60);

            const hours = Math.floor(remainingMins / 60);
            const mins = remainingMins % 60;
            const timeStr = hours > 0 ? `noch ${hours}h ${mins}m` : `noch ${mins}m`;

            etaString = `Ankunft ca. ${formatClockTime(targetTime)} Uhr (${timeStr})`;
        }

        // DEBUG: final state info
        if (isFinalState) {
            console.log("done:", challenge.done, "aborted:", challenge.aborted,
                "distanceKm:", distanceKm,
                "hasCompletedSegment:", !!completedSegment,
                "hasRemainingSegment:", !!remainingSegment,
                "seriesLength:", trackpointSeriesRef.current.length);
        }

        const result: FrozenState = {
            distanceKm,
            remainingKm,
            avgSpeedKmh: challenge.started ? avgSpeedKmh : 0,
            paceString,
            elapsedMs,
            etaString,
            isStarted: challenge.started,
            completedSegment,
            remainingSegment,
            trackpointKmSeries: trackpointSeriesRef.current || []
        };

        // Freeze state on done or aborted — all future calls return this
        if (isFinalState) {
            frozenRef.current = result;
        }

        return result;
    }, [challenge, trackpoints, location, nowMs, routeLine]);
}
