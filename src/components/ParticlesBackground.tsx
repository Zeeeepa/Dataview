
import React, { useEffect, useState, Suspense } from 'react';

// Lazy load to prevent top-level module crashes if import map fails or dependencies are missing
const Particles = React.lazy(() => import("@tsparticles/react"));

export const ParticlesBackground: React.FC = () => {
  const [init, setInit] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let mounted = true;
    
    const initParticles = async () => {
        try {
            // Dynamic imports for robustness
            const { initParticlesEngine } = await import("@tsparticles/react");
            const { loadSlim } = await import("@tsparticles/slim");

            await initParticlesEngine(async (engine: any) => {
              await loadSlim(engine);
            });
            if (mounted) setInit(true);
        } catch (e) {
            console.warn("Particles failed to init", e);
            if (mounted) setError(true);
        }
    };

    initParticles();
    return () => { mounted = false; };
  }, []);

  if (error) return null; // Gracefully fail
  if (!init) return null;

  return (
    <Suspense fallback={null}>
        <Particles
            id="tsparticles"
            options={{
                background: {
                color: {
                    value: "transparent",
                },
                },
                fpsLimit: 120,
                interactivity: {
                events: {
                    onHover: {
                    enable: true,
                    mode: "grab",
                    },
                },
                modes: {
                    grab: {
                    distance: 140,
                    links: {
                        opacity: 0.5,
                    },
                    },
                },
                },
                particles: {
                color: {
                    value: "#34D399",
                },
                links: {
                    color: "#34D399",
                    distance: 150,
                    enable: true,
                    opacity: 0.2,
                    width: 1,
                },
                move: {
                    direction: "none",
                    enable: true,
                    outModes: {
                    default: "bounce",
                    },
                    random: false,
                    speed: 0.5,
                    straight: false,
                },
                number: {
                    density: {
                    enable: true,
                    },
                    value: 60,
                },
                opacity: {
                    value: 0.3,
                },
                shape: {
                    type: "circle",
                },
                size: {
                    value: { min: 1, max: 3 },
                },
                },
                detectRetina: true,
            }}
            className="absolute inset-0 -z-10"
        />
    </Suspense>
  );
};
