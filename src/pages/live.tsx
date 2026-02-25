import { useEffect, useState, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { Inter } from 'next/font/google';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { useTrackpoints } from '../hooks/useTrackpoints';
import { useChallenge } from '../hooks/useChallenge';
import { useChallengeStats } from '../hooks/useChallengeStats';
import { useRouteReady, useRouteLine } from '../hooks/useRouteReady';
import { useRouter } from 'next/router';
import { challengeConfig } from '../lib/challengeConfig';
import { formatTime, getRelativeTimeString } from '../lib/geo';
import { formatLastUpdate, toDateSafe } from '../lib/time';
import type { Map as LeafletMap, CircleMarker, Circle, GeoJSON as LeafletGeoJSON } from 'leaflet';

const inter = Inter({ subsets: ['latin'] });

export default function LivePage() {
    const router = useRouter();
    return <Live key={router.asPath} />;
}

function Live() {
    const [mounted, setMounted] = useState(false);
    const { location, locationHistory, loading, error, isOffline } = useLiveLocation('live');
    const { trackpoints } = useTrackpoints();
    const { challenge } = useChallenge();
    const [now, setNow] = useState<number | null>(null);

    const [isAutoFollowing, setIsAutoFollowing] = useState(true);
    const [statsExpanded, setStatsExpanded] = useState(false);
    const [shareText, setShareText] = useState('Teilen');
    const [showCelebration, setShowCelebration] = useState(false);

    const mapRef = useRef<LeafletMap | null>(null);
    const markerRef = useRef<CircleMarker | null>(null);
    const accuracyCircleRef = useRef<Circle | null>(null);
    const completedRouteRef = useRef<LeafletGeoJSON | null>(null);
    const remainingRouteRef = useRef<LeafletGeoJSON | null>(null);
    const routeBoundsLoaded = useRef(false);
    const introAnimDoneRef = useRef(false);

    const routeReady = useRouteReady();
    const routeLine = useRouteLine();

    // Initial mount and ticker
    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (!mounted || challenge.done || challenge.aborted) return;

        setNow(Date.now());

        const interval = setInterval(() => {
            setNow(Date.now());
        }, 1000);

        return () => clearInterval(interval);
    }, [mounted, challenge.done, challenge.aborted]);

    // Invalidate map size after mount (fixes rendering on client-side navigation)
    useEffect(() => {
        if (mounted && mapRef.current) {
            requestAnimationFrame(() => {
                setTimeout(() => {
                    mapRef.current?.invalidateSize();
                }, 0);
            });
        }
    }, [mounted]);

    // Diagnostic log
    useEffect(() => {
        console.log("LIVE NAV", {
            pathname: window.location.pathname,
            ready: routeReady,
            hasRouteLine: !!routeLine
        });
    }, [routeReady, routeLine]);

    // Hook must be called before early returns
    const {
        distanceKm,
        remainingKm,
        avgSpeedKmh,
        paceString,
        elapsedMs,
        etaString,
        completedSegment,
        remainingSegment
    } = useChallengeStats(challenge, location, trackpoints, now);

    // Throttled display values: pace/speed every 5s, ETA every 30s
    const lastPaceUpdateRef = useRef(0);
    const lastEtaUpdateRef = useRef(0);
    const displayPaceRef = useRef(paceString);
    const displaySpeedRef = useRef(avgSpeedKmh);
    const displayEtaRef = useRef(etaString);

    const nowTime = now || Date.now();

    // Update immediately if transitioning from a placeholder to a real value
    const needsImmediatePace = displayPaceRef.current === "—" && paceString !== "—";
    if (nowTime - lastPaceUpdateRef.current >= 5000 || needsImmediatePace) {
        lastPaceUpdateRef.current = nowTime;
        displayPaceRef.current = paceString;
        displaySpeedRef.current = avgSpeedKmh;
    }

    const isPlaceholderEta = (str: string) => str.includes("wird berechnet") || str.includes("Warte") || str.includes("ersten Metern");
    const needsImmediateEta = isPlaceholderEta(displayEtaRef.current) && !isPlaceholderEta(etaString);
    if (nowTime - lastEtaUpdateRef.current >= 30000 || needsImmediateEta) {
        lastEtaUpdateRef.current = nowTime;
        displayEtaRef.current = etaString;
    }

    const displayPace = displayPaceRef.current;
    const displaySpeed = displaySpeedRef.current;
    const displayEta = displayEtaRef.current;

    // Dynamic import for Leaflet (CSR only)
    useEffect(() => {
        if (!mounted || typeof window === 'undefined') return;

        (async function initMap() {
            const L = (await import('leaflet')).default;
            // @ts-ignore
            await import('leaflet/dist/leaflet.css');

            if (!mapRef.current) {
                // Initialize map
                const map = L.map('map', {
                    zoomControl: false,
                    attributionControl: false
                }).setView([47.8, 16.8], 10);

                mapRef.current = map;

                // Dark map tiles (CartoDB Dark Matter)
                L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                    maxZoom: 19,
                    subdomains: 'abcd'
                }).addTo(map);

                // Load GeoJSON route just for initial bounds fitting
                fetch(challengeConfig.routeGeoJsonUrl)
                    .then(res => res.json())
                    .then(geojsonData => {
                        // Draw the full route as a faint base layer
                        const baseRoute = L.geoJSON(geojsonData, {
                            style: {
                                color: '#334155',
                                weight: 4,
                                opacity: 0.5,
                                dashArray: '6, 8'
                            }
                        }).addTo(map);

                        // Fit to route initially if we have no location
                        if (!location && !routeBoundsLoaded.current) {
                            map.fitBounds(baseRoute.getBounds(), { padding: [50, 50] });
                            routeBoundsLoaded.current = true;
                        }
                    })
                    .catch(e => console.error("Error loading route geojson:", e));

                // Add marker
                markerRef.current = L.circleMarker([0, 0], {
                    radius: 8,
                    fillColor: '#10b981',
                    color: '#ffffff',
                    weight: 2,
                    opacity: 1,
                    fillOpacity: 1
                }).addTo(map);

                accuracyCircleRef.current = L.circle([0, 0], {
                    radius: 0,
                    color: '#10b981',
                    weight: 1,
                    fillColor: '#10b981',
                    fillOpacity: 0.1
                }).addTo(map);

                // Stop auto-following if user pans
                map.on('dragstart', () => setIsAutoFollowing(false));
            }
        })();

        return () => {
            if (mapRef.current) {
                mapRef.current.remove();
                mapRef.current = null;
            }
        };
    }, [mounted]);

    // Update markers when location changes
    useEffect(() => {
        if (!mounted || !mapRef.current || !location) return;

        const { lat, lon, accuracy } = location;

        if (markerRef.current) markerRef.current.setLatLng([lat, lon]);
        if (accuracyCircleRef.current) {
            accuracyCircleRef.current.setLatLng([lat, lon]);
            accuracyCircleRef.current.setRadius(accuracy);
        }

        // Cinematic map intro animation (runs only once per page load)
        if (!introAnimDoneRef.current && mapRef.current && markerRef.current) {
            introAnimDoneRef.current = true;
            setIsAutoFollowing(false);

            // Short pause to show route overview, then fly
            setTimeout(() => {
                if (mapRef.current) {
                    mapRef.current.flyTo([lat, lon], 15, {
                        duration: 1.6,
                        easeLinearity: 0.25
                    });

                    // Micro-zoom for clarity after flyTo completes
                    setTimeout(() => {
                        if (mapRef.current) {
                            mapRef.current.setZoom(16, { animate: true });
                            setTimeout(() => setIsAutoFollowing(true), 600);
                        }
                    }, 1800);
                }
            }, 500);
            return;
        }

        if (isAutoFollowing) {
            mapRef.current.setView([lat, lon], mapRef.current.getZoom(), {
                animate: true,
                duration: 0.5
            });
        }
    }, [location, isAutoFollowing, mounted]);

    // Draw completed/remaining route segments dynamically
    useEffect(() => {
        if (!mounted || !mapRef.current) return;

        (async () => {
            const L = (await import('leaflet')).default;
            const map = mapRef.current;
            if (!map) return;

            // Clear previous segments
            if (completedRouteRef.current) {
                map.removeLayer(completedRouteRef.current);
                completedRouteRef.current = null;
            }
            if (remainingRouteRef.current) {
                map.removeLayer(remainingRouteRef.current);
                remainingRouteRef.current = null;
            }

            console.log("LIVE SEGMENTS", {
                done: challenge.done, aborted: challenge.aborted,
                hasCompleted: !!completedSegment, hasRemaining: !!remainingSegment
            });

            // Draw completed segment — gold if done, red if aborted, green if active
            if (completedSegment) {
                const routeColor = challenge.aborted ? '#ef4444' : (challenge.done ? '#FFD700' : '#22c55e');
                const routeWeight = (challenge.done || challenge.aborted) ? 7 : 6;

                // Glow layer (thick, low opacity) for done/aborted states
                if (challenge.done || challenge.aborted) {
                    const glowColor = challenge.aborted ? '#ef4444' : '#FFD700';
                    L.geoJSON(completedSegment, {
                        style: {
                            color: glowColor,
                            weight: 16,
                            opacity: 0.2,
                            lineCap: 'round',
                            lineJoin: 'round'
                        }
                    }).addTo(map);
                }

                completedRouteRef.current = L.geoJSON(completedSegment, {
                    style: {
                        color: routeColor,
                        weight: routeWeight,
                        opacity: 1
                    }
                }).addTo(map);
            }

            // Draw remaining segment (slate, dashed, thin)
            if (remainingSegment) {
                remainingRouteRef.current = L.geoJSON(remainingSegment, {
                    style: {
                        color: '#334155',
                        weight: 4,
                        opacity: 0.5,
                        dashArray: '6, 8'
                    }
                }).addTo(map);
            }
        })();
    }, [completedSegment, remainingSegment, mounted, challenge.done, challenge.aborted]);

    // Show celebration on finish (success only, not aborted)
    useEffect(() => {
        if (challenge.done && !challenge.aborted) {
            setShowCelebration(true);
        }
    }, [challenge.done, challenge.aborted]);

    const handleToggleFollow = () => {
        const next = !isAutoFollowing;
        setIsAutoFollowing(next);
        if (next && location && mapRef.current) {
            mapRef.current.setView([location.lat, location.lon], 15, { animate: true });
        }
    };

    const handleShare = async () => {
        const url = window.location.href;
        if (navigator.share) {
            try {
                await navigator.share({
                    title: challengeConfig.challengeTitle,
                    text: 'Verfolge uns live bei der 100km Challenge!',
                    url: url,
                });
                return;
            } catch (err) {
                console.error('Share failed:', err);
            }
        }
        navigator.clipboard.writeText(url);
        setShareText('Kopiert!');
        setTimeout(() => setShareText('Teilen'), 2000);
    };

    if (!mounted) return null;

    const isSuccess = challenge.done && !challenge.aborted;
    const isAborted = challenge.aborted;
    const isFinalState = challenge.done || challenge.aborted;
    const connectionText = isAborted ? 'ABGEBROCHEN' : (isSuccess ? 'GESCHAFFT' : (isOffline ? 'Offline' : (loading ? 'Connecting...' : (error ? 'Error' : 'LIVE'))));
    const isLivePulse = (challenge.started && !isOffline) || isSuccess;
    const goldGradient = { background: 'linear-gradient(90deg, #FFD700, #FFA500)', WebkitBackgroundClip: 'text' as const, WebkitTextFillColor: 'transparent' as const };
    const statColor = isSuccess ? goldGradient : (isAborted ? { color: '#ef4444' } : {});

    return (
        <div className={inter.className} style={{ display: 'flex', flexDirection: 'column', height: '100vh', margin: 0, backgroundColor: '#020617', color: 'white', overflow: 'hidden' }}>
            <Head>
                <title>Live Map | {challengeConfig.challengeTitle}</title>
            </Head>

            {/* Futuristic Top HUD */}
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, padding: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', pointerEvents: 'none' }}>

                {/* Left: Back Button */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', pointerEvents: 'auto' }}>
                    {/* Minimal Back Button */}
                    <Link href="/" style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(12px)',
                        padding: '0.5rem 1rem', borderRadius: '9999px',
                        border: '1px solid rgba(255,255,255,0.1)',
                        fontSize: '0.875rem', fontWeight: 600, color: '#94a3b8',
                        textDecoration: 'none', transition: 'all 0.2s'
                    }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                        Zur Übersicht
                    </Link>
                </div>

                {/* Center: LIVE Badge & Last Update */}
                <div style={{ position: 'absolute', top: '1rem', left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', pointerEvents: 'auto' }}>
                    <div style={{ background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(12px)', padding: '0.5rem 1rem', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', gap: '0.5rem', boxShadow: isLivePulse ? '0 0 15px rgba(16,185,129,0.3)' : '0 4px 20px rgba(0,0,0,0.5)' }}>
                        <div style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            backgroundColor: isLivePulse ? '#10b981' : '#f59e0b',
                            boxShadow: isLivePulse ? '0 0 10px #10b981' : 'none',
                            animation: isLivePulse ? 'pulse 2s infinite' : 'none'
                        }} />
                        <span style={{ fontSize: '0.875rem', fontWeight: '700', letterSpacing: '0.05em', color: isLivePulse ? '#f8fafc' : '#cbd5e1' }}>{connectionText}</span>
                    </div>
                </div>

                {/* Right: Actions */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', pointerEvents: 'auto' }}>
                    <button onClick={handleToggleFollow} style={{ background: isAutoFollowing ? 'rgba(13, 148, 136, 0.8)' : 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(12px)', color: 'white', border: '1px solid rgba(255,255,255,0.1)', padding: '0.5rem 1rem', borderRadius: '9999px', fontSize: '0.875rem', fontWeight: '600', cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="3"></circle></svg>
                        {isAutoFollowing ? 'Tracking' : 'Frei'}
                    </button>
                    {/* Share Button preserved for utility, kept minimal */}
                    <button onClick={handleShare} style={{ background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(12px)', color: '#94a3b8', border: '1px solid rgba(255,255,255,0.1)', padding: '0.4rem 0.8rem', borderRadius: '9999px', fontSize: '0.75rem', fontWeight: '600', cursor: 'pointer', alignItems: 'center', display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                        {shareText}
                    </button>
                </div>

            </div>

            {/* Map Container */}
            <div id="map" style={{ flexGrow: 1, backgroundColor: '#020617' }} />

            {/* Mobile-First Stats Drawer */}
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 1000, pointerEvents: 'none' }}>
                <div style={{ background: 'linear-gradient(180deg, rgba(2,6,23,0) 0%, rgba(2,6,23,0.9) 100%)', padding: '1rem', paddingBottom: '2rem', pointerEvents: 'auto', borderTop: '1px solid rgba(255,255,255,0.05)', backdropFilter: 'blur(8px)' }}>

                    {/* Header line */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '1rem', cursor: 'pointer' }} onClick={() => setStatsExpanded(!statsExpanded)}>
                        <div>
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 600 }}>Seit Start</div>
                            <div style={{ fontSize: '2rem', fontWeight: '800', lineHeight: 1, ...statColor }}>{challenge.started ? formatTime(elapsedMs) : '00h 00m 00s'}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 600 }}>Zurückgelegt</div>
                            <div style={{ fontSize: '1.5rem', fontWeight: '800', lineHeight: 1, ...(isSuccess ? goldGradient : (isAborted ? { color: '#ef4444' } : { color: '#2dd4bf' })) }}>{distanceKm.toFixed(1)} <span style={{ fontSize: '1rem', color: '#94a3b8' }}>km</span></div>
                        </div>
                    </div>

                    {/* Progress Bar */}
                    {challenge.started && (
                        <div style={{ height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '9999px', overflow: 'hidden', position: 'relative', marginBottom: statsExpanded ? '1rem' : '0' }}>
                            <div style={{
                                position: 'absolute', top: 0, left: 0, height: '100%',
                                width: `${Math.min(100, (distanceKm / challengeConfig.plannedDistanceKm) * 100)}%`,
                                background: isSuccess ? 'linear-gradient(90deg, #facc15, #FFA500)' : (isAborted ? '#ef4444' : 'linear-gradient(90deg, #0d9488, #2dd4bf)'),
                                boxShadow: isSuccess ? '0 0 15px #facc15' : (isAborted ? '0 0 10px #ef4444' : '0 0 10px #2dd4bf'),
                                transition: 'width 1s ease-out'
                            }} />
                        </div>
                    )}

                    {/* Expandable Inner Stats */}
                    {statsExpanded && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1.5rem', animation: 'fadeIn 0.2s' }}>
                            <div>
                                <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase' }}>Ø Pace</div>
                                <div style={{ fontSize: '1.25rem', fontWeight: '700', ...statColor }}>{displayPace}</div>
                            </div>
                            <div>
                                <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase' }}>Ø Speed</div>
                                <div style={{ fontSize: '1.25rem', fontWeight: '700', ...statColor }}>{displaySpeed.toFixed(1)} <span style={{ fontSize: '0.875rem', color: '#64748b' }}>km/h</span></div>
                            </div>
                            <div>
                                <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase' }}>Verbleibend</div>
                                <div style={{ fontSize: '1.25rem', fontWeight: '700' }}>{remainingKm.toFixed(1)} <span style={{ fontSize: '0.875rem', color: '#64748b' }}>km</span></div>
                            </div>
                            {!isFinalState && (
                                <div>
                                    <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase' }}>Zielzeit (ETA)</div>
                                    <div style={{ fontSize: '1rem', fontWeight: '700', color: 'white' }}>
                                        {displayEta}
                                    </div>
                                </div>
                            )}
                            {isAborted && (
                                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '0.5rem', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '0.5rem', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
                                    <div style={{ fontSize: '0.875rem', fontWeight: '700', color: '#ef4444' }}>⚠️ Challenge abgebrochen</div>
                                    <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.25rem' }}>Kein Teilnehmer mehr übrig.</div>
                                </div>
                            )}
                            {challenge.startTime && (
                                <div style={{ gridColumn: '1 / -1', marginTop: '0.5rem', fontSize: '0.75rem', color: '#64748b', textAlign: 'center' }}>
                                    Start: {toDateSafe(challenge.startTime)?.toLocaleString('de-DE')}
                                </div>
                            )}
                        </div>
                    )}

                    <div style={{ textAlign: 'center', marginTop: statsExpanded ? '1rem' : '0.5rem' }} onClick={() => setStatsExpanded(!statsExpanded)}>
                        <div style={{ width: '32px', height: '4px', background: 'rgba(255,255,255,0.2)', borderRadius: '9999px', margin: '0 auto', cursor: 'pointer' }} />
                    </div>
                </div>
            </div>

            {/* Celebration Overlay */}
            {showCelebration && (
                <div style={{
                    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2000,
                    background: 'linear-gradient(180deg, rgba(2,6,23,0.95) 0%, rgba(2,6,23,0) 100%)',
                    padding: '2rem 1rem', textAlign: 'center',
                    animation: 'fadeIn 0.5s ease'
                }}>
                    <button
                        onClick={() => setShowCelebration(false)}
                        style={{
                            position: 'absolute', top: '1rem', right: '1rem',
                            background: 'rgba(255,255,255,0.1)', border: 'none',
                            color: 'white', fontSize: '1.25rem', width: '36px', height: '36px',
                            borderRadius: '50%', cursor: 'pointer', display: 'flex',
                            alignItems: 'center', justifyContent: 'center'
                        }}
                    >✕</button>
                    <div style={{ fontSize: '3rem', marginBottom: '0.5rem' }}>🎉</div>
                    <h2 style={{ fontSize: '1.5rem', fontWeight: '800', color: '#FFD700', margin: '0 0 0.25rem' }}>
                        Challenge geschafft!
                    </h2>
                    <p style={{ color: '#94a3b8', fontSize: '0.875rem', margin: '0 0 1.5rem' }}>
                        Neusiedlersee 100km gemeistert
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', maxWidth: '400px', margin: '0 auto' }}>
                        <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1rem' }}>
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Strecke</div>
                            <div style={{ fontSize: '1.5rem', fontWeight: '800', background: 'linear-gradient(90deg, #FFD700, #FFA500)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                {(challenge.finalDistance || distanceKm).toFixed(1)} km
                            </div>
                        </div>
                        <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1rem' }}>
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Zeit</div>
                            <div style={{ fontSize: '1.5rem', fontWeight: '800', background: 'linear-gradient(90deg, #FFD700, #FFA500)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                {formatTime(elapsedMs)}
                            </div>
                        </div>
                        <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1rem' }}>
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Ø Pace</div>
                            <div style={{ fontSize: '1.5rem', fontWeight: '800', background: 'linear-gradient(90deg, #FFD700, #FFA500)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                {paceString}
                            </div>
                        </div>
                        <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1rem' }}>
                            <div style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Team</div>
                            <div style={{ fontSize: '1.5rem', fontWeight: '800', background: 'linear-gradient(90deg, #FFD700, #FFA500)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                                {challenge.participants} / 6
                            </div>
                        </div>
                    </div>
                    {/* Confetti particles */}
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none', overflow: 'hidden' }}>
                        {Array.from({ length: 30 }).map((_, i) => (
                            <div key={i} style={{
                                position: 'absolute',
                                top: '-10px',
                                left: `${Math.random() * 100}%`,
                                width: `${6 + Math.random() * 6}px`,
                                height: `${6 + Math.random() * 6}px`,
                                background: ['#FFD700', '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7'][i % 6],
                                borderRadius: Math.random() > 0.5 ? '50%' : '2px',
                                animation: `confettiFall ${2 + Math.random() * 2}s ease-in ${Math.random() * 1.5}s forwards`,
                                opacity: 0.9,
                                transform: `rotate(${Math.random() * 360}deg)`
                            }} />
                        ))}
                    </div>
                </div>
            )}

            <style dangerouslySetInnerHTML={{
                __html: `
                @keyframes pulse {
                    0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.4); }
                    70% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0); }
                    100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
                }
                @keyframes fadeIn {
                    from { opacity: 0; transform: translateY(10px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                @keyframes confettiFall {
                    0% { transform: translateY(0) rotate(0deg); opacity: 1; }
                    100% { transform: translateY(80vh) rotate(720deg); opacity: 0; }
                }
                .leaflet-control-container .leaflet-routing-container-hide {
                    display: none;
                }
            `}} />
        </div >
    );
}
