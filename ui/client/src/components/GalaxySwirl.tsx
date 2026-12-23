import React, { useEffect, useRef } from 'react';

interface GalaxySwirlProps {
  opacity?: number;
  paused?: boolean;
}

export const GalaxySwirl: React.FC<GalaxySwirlProps> = ({ opacity = 0.12, paused = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef({ x: -1000, y: -1000 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('mousemove', handleMouseMove);

    // Generate stars and galaxy particles
    const starCount = 300;
    const stars: Array<{
      x: number;
      y: number;
      size: number;
      baseAlpha: number;
      twinkleSpeed: number;
      twinkleOffset: number;
      color: string;
    }> = [];

    const starColors = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', 'var(--cobalt)'];

    for (let i = 0; i < starCount; i++) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 2.2 + 0.5,
        baseAlpha: Math.random() * 0.7 + 0.3,
        twinkleSpeed: Math.random() * 0.03 + 0.01,
        twinkleOffset: Math.random() * Math.PI * 2,
        color: starColors[Math.floor(Math.random() * starColors.length)]
      });
    }

    // Galaxy arms particles
    const galaxyParticlesCount = 600;
    const galaxyParticles: Array<{
      angle: number;
      distance: number;
      size: number;
      speed: number;
      arm: number;
      color: string;
    }> = [];

    const galaxyColors = ['#FFFFFF', 'var(--cobalt)', '#FFFFFF', '#FFFFFF', 'var(--cobalt)'];
    const arms = 3;

    for (let i = 0; i < galaxyParticlesCount; i++) {
      const arm = i % arms;
      const distance = Math.random() * (Math.min(width, height) * 0.6);
      const angle = (arm * ((Math.PI * 2) / arms)) + (distance * 0.002) + (Math.random() * 0.5 - 0.25);
      galaxyParticles.push({
        angle,
        distance,
        size: Math.random() * 2.5 + 0.8,
        speed: (Math.random() * 0.001 + 0.0005) * (1 - distance / (Math.min(width, height) * 0.7)),
        arm,
        color: galaxyColors[Math.floor(Math.random() * galaxyColors.length)]
      });
    }

    let time = 0;

    const render = () => {
      if (!paused) {
        time += 0.01;
      }
      ctx.clearRect(0, 0, width, height);

      // Draw deep space gradient background glow
      const centerX = width * 0.5;
      const centerY = height * 0.45;
      
      const coreGradient = ctx.createRadialGradient(centerX, centerY, 10, centerX, centerY, Math.max(width, height) * 0.7);
      coreGradient.addColorStop(0, 'rgba(255,255,255, 0.04)');
      coreGradient.addColorStop(0.3, 'rgba(0,229,255, 0.025)');
      coreGradient.addColorStop(0.7, 'rgba(9,9,9, 0.008)');
      coreGradient.addColorStop(1, 'transparent');

      ctx.fillStyle = coreGradient;
      ctx.fillRect(0, 0, width, height);

      // Render Twinkling Stars
      stars.forEach((star, idx) => {
        const alpha = star.baseAlpha * (0.5 + 0.5 * Math.sin(time * star.twinkleSpeed * 60 + star.twinkleOffset));
        ctx.fillStyle = star.color;
        ctx.globalAlpha = alpha * opacity;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fill();

        // Subtle parallax movement
        if (!paused) {
          star.y -= 0.1;
          if (star.y < 0) star.y = height;
        }
      });

      // Render Swirling Galaxy Spiral
      ctx.save();
      ctx.translate(centerX, centerY);

      // Mouse interactive tilt
      const mouseDx = (mouseRef.current.x - centerX) * 0.00005;
      const mouseDy = (mouseRef.current.y - centerY) * 0.00005;

      galaxyParticles.forEach((p) => {
        if (!paused) {
          p.angle += p.speed;
        }
        
        // Calculate coordinates along spiral arm
        const currentAngle = p.angle + time * 0.2;
        const x = Math.cos(currentAngle) * p.distance + mouseDx * p.distance;
        const y = Math.sin(currentAngle) * p.distance * 0.55 + mouseDy * p.distance; // Elliptical tilt for 3D perspective

        // Distance attenuation for opacity
        const distRatio = 1 - (p.distance / (Math.min(width, height) * 0.6));
        const alpha = Math.max(0, distRatio) * 0.8 * opacity;

        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw bright galaxy core
      const coreGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, 120);
      coreGlow.addColorStop(0, `rgba(255,255,255, ${0.08 * opacity})`);
      coreGlow.addColorStop(0.3, `rgba(255,255,255, ${0.05 * opacity})`);
      coreGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(0, 0, 120, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, [opacity, paused]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
};
