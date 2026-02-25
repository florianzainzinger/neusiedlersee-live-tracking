import { useEffect, useState, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { Inter } from 'next/font/google';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { useTrackpoints } from '../hooks/useTrackpoints';
import { useChallenge } from '../hooks/useChallenge';
import { useChallengeStats } from '../hooks/useChallengeStats';
import { usePhotos } from '../hooks/usePhotos';
import { challengeConfig } from '../lib/challengeConfig';
import { formatTime, getRelativeTimeString } from '../lib/geo';
import { formatLastUpdate, toDateSafe } from '../lib/time';
import Countdown from '../components/Countdown';

const inter = Inter({ subsets: ['latin'] });

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const { location, locationHistory, loading, error, isOffline } = useLiveLocation('live');
  const { trackpoints, loading: trackpointsLoading } = useTrackpoints();
  const { challenge, loading: challengeLoading } = useChallenge();
  const [now, setNow] = useState<number | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);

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

  // Hook must be called before early return
  const {
    distanceKm,
    remainingKm,
    avgSpeedKmh,
    paceString,
    elapsedMs,
    etaString,
    trackpointKmSeries
  } = useChallengeStats(challenge, location, trackpoints, now);

  const { photos } = usePhotos(trackpointKmSeries);

  // Throttled display values: pace/speed every 5s, ETA every 30s
  const lastPaceUpdateRef = useRef(0);
  const lastEtaUpdateRef = useRef(0);
  const displayPaceRef = useRef(paceString);
  const displaySpeedRef = useRef(avgSpeedKmh);
  const displayEtaRef = useRef(etaString);

  const isAborted = challenge.aborted;
  const isSuccess = challenge.done && !isAborted;
  const isFinalState = challenge.done || challenge.aborted;
  const goldGradient = { background: 'linear-gradient(90deg, #facc15, #FFA500)', WebkitBackgroundClip: 'text' as const, WebkitTextFillColor: 'transparent' as const };
  const statColor = isSuccess ? goldGradient : (isAborted ? { color: '#ef4444' } : { color: '#f8fafc' });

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

  // Show celebration on finish (success only)
  useEffect(() => {
    if (challenge.done && !challenge.aborted && typeof window !== 'undefined') {
      import('js-confetti').then((module) => {
        const JSConfetti = module.default;
        const jsConfetti = new JSConfetti();
        jsConfetti.addConfetti({
          confettiColors: ['#FFD700', '#FFA500', '#FFF8DC', '#ffffff', '#0d9488'],
          confettiNumber: 150,
        });
      });
    }
  }, [challenge.done, challenge.aborted]);

  if (!mounted) return null;

  const isLivePulse = challenge.started && !isOffline && !error;

  const progressPercent = Math.min(100, (distanceKm / challengeConfig.plannedDistanceKm) * 100);

  return (
    <div className={inter.className} style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #020617 0%, #0f172a 100%)',
      color: '#f8fafc',
      fontFamily: 'Inter, sans-serif'
    }}>
      <Head>
        <title>{challengeConfig.challengeTitle}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </Head>

      {/* DEV Debug Box */}
      {mounted && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get("debug") === "1" && (
        <div style={{ position: 'fixed', bottom: 10, left: 10, zIndex: 9999, background: 'rgba(0,0,0,0.8)', padding: '10px', borderRadius: '8px', fontSize: '10px', fontFamily: 'monospace', maxWidth: '300px' }}>
          <div style={{ color: '#0f0' }}>DEBUG PANEL</div>
          <div>Trackpoints: {trackpoints.length}</div>
          <div>Current Dist: {distanceKm.toFixed(3)} km</div>
          {photos.length > 0 && (
            <div style={{ marginTop: '5px', borderTop: '1px solid #333', paddingTop: '5px' }}>
              Photo 0:
              <div>ID: {photos[0].id}</div>
              <div>tsMs: {photos[0].timestamp}</div>
              <div>kmText: {photos[0].kmMarkerText}</div>
            </div>
          )}
        </div>
      )}

      {/* Hero Header */}
      <header style={{
        padding: '4rem 2rem 5rem',
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
        borderBottom: '1px solid rgba(255,255,255,0.05)'
      }}>
        <div style={{ position: 'absolute', top: '-50%', left: '-50%', width: '200%', height: '200%', background: 'radial-gradient(circle, rgba(13,148,136,0.05) 0%, rgba(2,6,23,0) 50%)', pointerEvents: 'none' }} />

        <div style={{ maxWidth: '800px', margin: '0 auto', position: 'relative', zIndex: 10 }}>
          {/* Abort Banner */}
          {challenge.aborted && (
            <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '1rem', borderRadius: '1rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'flex-start', gap: '1rem', textAlign: 'left' }}>
              <div style={{ color: '#ef4444', marginTop: '2px' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
              </div>
              <div>
                <h3 style={{ margin: 0, color: '#ef4444', fontSize: '1rem', fontWeight: '600', marginBottom: '0.25rem' }}>Challenge abgebrochen</h3>
                <p style={{ margin: 0, color: '#fca5a5', fontSize: '0.875rem' }}>
                  Es ist kein Teilnehmer mehr auf der Strecke. Die Aufzeichnung wurde gestoppt.
                </p>
              </div>
            </div>
          )}

          {/* Status Badge */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'rgba(255,255,255,0.03)', padding: '6px 16px', border: '1px solid rgba(255,255,255,0.1)', marginBottom: '2rem', borderRadius: '9999px' }}>
            {challenge.aborted ? (
              <>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#ef4444', letterSpacing: '0.05em' }}>ABGEBROCHEN</span>
              </>
            ) : challenge.done ? (
              <>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#FFD700' }} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#FFD700', letterSpacing: '0.05em' }}>GESCHAFFT</span>
              </>
            ) : challenge.started ? (
              <>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981', boxShadow: '0 0 10px #10b981', animation: 'pulse 2s infinite' }} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#10b981', letterSpacing: '0.05em' }}>LIVE</span>
              </>
            ) : (
              <>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#f59e0b' }} />
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#f59e0b', letterSpacing: '0.05em' }}>STARTING SOON</span>
              </>
            )}
          </div>

          <h1 style={{ fontSize: '3rem', fontWeight: '800', margin: '0 0 1rem', letterSpacing: '-0.02em', background: 'linear-gradient(to right, #ffffff, #94a3b8)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            {challengeConfig.challengeTitle}
          </h1>
          <p style={{ fontSize: '1.25rem', color: '#94a3b8', margin: '0 0 3rem', lineHeight: '1.6', fontWeight: 300 }}>
            {challengeConfig.challengeSubtitle}
          </p>

          <Countdown />

          <Link href="/live" style={{ textDecoration: 'none' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.75rem',
              background: 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
              color: 'white',
              padding: '1.25rem 2.5rem',
              borderRadius: '9999px',
              fontSize: '1.125rem',
              fontWeight: '600',
              boxShadow: '0 0 20px rgba(13, 148, 136, 0.4), inset 0 1px 0 rgba(255,255,255,0.2)',
              cursor: 'pointer',
              transition: 'all 0.2s ease-out'
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"></polygon></svg>
              Live Map Öffnen
            </div>
          </Link>
        </div>
      </header>

      <main style={{ maxWidth: '1100px', margin: '-3rem auto 0', padding: '0 1rem 4rem', position: 'relative', zIndex: 20 }}>

        {/* Progress Bar Area */}
        {(challenge.started || isFinalState) && (
          <div style={{ background: 'rgba(30,30,40,0.4)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1.5rem', padding: '2rem', marginBottom: '2rem', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', alignItems: 'flex-end' }}>
              <div>
                <div style={{ color: '#94a3b8', fontSize: '0.875rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600, marginBottom: '0.5rem' }}>Fortschritt</div>
                <div style={{ fontSize: '2.5rem', fontWeight: 800, ...statColor, lineHeight: 1 }}>{distanceKm.toFixed(1)} <span style={{ fontSize: '1.25rem', color: '#64748b' }}>km</span></div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ color: '#94a3b8', fontSize: '0.875rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600, marginBottom: '0.5rem' }}>Ziel</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 600, color: '#cbd5e1', lineHeight: 1 }}>{challengeConfig.plannedDistanceKm} km</div>
              </div>
            </div>
            {/* Minimal glowing progress bar */}
            <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden', position: 'relative', borderRadius: '9999px' }}>
              <div
                className={(challenge.started && !challenge.done && !challenge.aborted) ? "shimmerWalk" : ""}
                style={{
                  position: 'absolute', top: 0, left: 0, height: '100%',
                  width: `${progressPercent}%`,
                  background: isSuccess ? 'linear-gradient(90deg, #facc15, #FFA500)' : (challenge.aborted ? '#ef4444' : 'linear-gradient(90deg, #0d9488, #2dd4bf)'),
                  boxShadow: isSuccess ? '0 0 15px #facc15' : (challenge.aborted ? '0 0 15px #ef4444' : '0 0 10px #2dd4bf'),
                  transition: 'width 1s ease-out'
                }} />
            </div>
          </div>
        )}

        {/* Core Stats Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>

          {/* Elapsed Time */}
          <div style={{ background: 'rgba(255,255,255,0.02)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Dauer</div>
              <div style={{ color: '#0d9488' }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg></div>
            </div>
            <div style={{ fontSize: '2rem', fontWeight: '700', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
              {challenge.started ? formatTime(elapsedMs) : '00h 00m 00s'}
            </div>
            <div style={{ fontSize: '0.875rem', color: '#64748b', marginTop: '0.75rem' }}>
              {challenge.started ? 'Seit Start' : 'Wartet auf Startkommando'}
            </div>
          </div>

          {/* Ø Pace */}
          <div style={{ background: 'rgba(255,255,255,0.02)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Ø Pace</div>
              <div style={{ color: '#0d9488' }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></div>
            </div>
            <div style={{ fontSize: '2rem', fontWeight: '700', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
              {displayPace}
            </div>
            <div style={{ fontSize: '0.875rem', color: '#64748b', marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
              <span style={{ background: 'rgba(255,255,255,0.05)', padding: '2px 6px', borderRadius: '4px' }}>Ø {displaySpeed.toFixed(1)} km/h</span>
            </div>
          </div>

          {/* ETA */}
          <div style={{ background: 'rgba(255,255,255,0.02)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Zielzeit (ETA)</div>
              <div style={{ color: '#0d9488' }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg></div>
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: '600', ...statColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.4 }}>
              {displayEta}
            </div>
            <div style={{ fontSize: '0.875rem', color: '#64748b', marginTop: '0.75rem' }}>
              Noch {remainingKm.toFixed(1)} km
            </div>
          </div>

          {/* Participants x/6 */}
          <div style={{ background: 'rgba(255,255,255,0.02)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
            <div style={{ color: '#0d9488', marginBottom: '0.5rem' }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
            </div>
            <div style={{ fontSize: '2.5rem', fontWeight: '800', color: '#f8fafc', lineHeight: 1 }}>
              {challenge.participants} <span style={{ fontSize: '1.5rem', color: '#64748b', fontWeight: 500 }}>/ 6</span>
            </div>
            <div style={{ fontSize: '0.875rem', color: '#94a3b8', marginTop: '0.5rem', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Teamgröße
            </div>
          </div>

        </div>



        {/* --- PHOTO DIARY SECTION --- */}
        <div style={{ marginTop: '4rem' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: '700', color: '#94a3b8', letterSpacing: '0.1em', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
            TAGEBUCH
          </h2>

          {photos.length === 0 ? (
            <div style={{
              background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)',
              borderRadius: '1rem', padding: '3rem 2rem', textAlign: 'center', color: '#64748b'
            }}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 1rem', opacity: 0.4 }}><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
              <div style={{ fontSize: '0.875rem' }}>Noch keine Fotos vorhanden</div>
            </div>
          ) : (
            <div style={{
              display: 'columns' as any, columns: '320px 3', gap: '1.5rem'
            }}>
              {photos.map((photo, index) => {
                const photoDate = new Date(photo.timestamp);
                const timeStr = `${photoDate.getHours().toString().padStart(2, '0')}:${photoDate.getMinutes().toString().padStart(2, '0')}`;

                return (
                  <div key={photo.id} style={{
                    position: 'relative', borderRadius: '1rem', overflow: 'hidden',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.5)', background: '#0a0e1a',
                    border: '1px solid rgba(255,255,255,0.05)', transition: 'all 0.3s ease',
                    cursor: 'pointer', breakInside: 'avoid' as any, marginBottom: '1.5rem',
                    animation: `photoFadeIn 0.6s ease ${index * 0.1}s both`
                  }}
                    className="photo-card"
                    onClick={() => setSelectedPhoto(photo.url)}
                  >
                    <img
                      src={photo.url}
                      alt="Challenge Photo"
                      loading="lazy"
                      style={{
                        width: '100%', display: 'block', objectFit: 'contain',
                        maxHeight: '60vh', transition: 'transform 0.5s ease'
                      }}
                    />
                    <div style={{
                      position: 'absolute', top: 0, left: 0, right: 0,
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      padding: '8px 10px', pointerEvents: 'none'
                    }}>
                      <div style={{
                        background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
                        color: 'white', fontSize: '0.8rem', fontWeight: 600,
                        padding: '4px 8px', borderRadius: '8px',
                        display: 'flex', alignItems: 'center', gap: '4px'
                      }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                        {timeStr}
                      </div>
                      <div style={{
                        background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
                        color: 'white', fontSize: '0.8rem', fontWeight: 600,
                        padding: '4px 8px', borderRadius: '8px',
                        display: 'flex', alignItems: 'center', gap: '4px'
                      }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
                        {photo.kmMarkerText !== "—" ? `${photo.kmMarkerText} km` : "— km"}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Fullscreen Photo Modal */}
        {selectedPhoto && (
          <div
            onClick={() => setSelectedPhoto(null)}
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(0, 0, 0, 0.95)', zIndex: 9999,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'zoom-out', animation: 'modalFadeIn 0.3s ease'
            }}
          >
            <button
              onClick={(e) => { e.stopPropagation(); setSelectedPhoto(null); }}
              style={{
                position: 'absolute', top: '1.5rem', right: '1.5rem',
                background: 'rgba(255,255,255,0.1)', border: 'none',
                color: 'white', fontSize: '1.5rem', width: '48px', height: '48px',
                borderRadius: '50%', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center',
                backdropFilter: 'blur(8px)'
              }}
            >
              ✕
            </button>
            <img
              src={selectedPhoto}
              alt="Fullscreen Photo"
              style={{
                maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain',
                borderRadius: '0.5rem', boxShadow: '0 20px 60px rgba(0,0,0,0.8)'
              }}
            />
          </div>
        )}

      </main>

      {/* Global CSS for Animations */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @keyframes pulse {
            0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.4); }
            70% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0); }
            100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
        }
        .photo-card:hover {
            border-color: rgba(45, 212, 191, 0.5) !important;
            box-shadow: 0 0 20px rgba(45, 212, 191, 0.15) !important;
            transform: translateY(-4px);
        }
        .photo-card:hover img {
            transform: scale(1.05);
        }
        @keyframes photoFadeIn {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }
        @keyframes modalFadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
      `}} />
    </div>
  );
}
