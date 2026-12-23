import React, { useEffect, useRef } from 'react';

interface CyberCosmosProps {
  opacity?: number;
  paused?: boolean;
}

export const CyberCosmos: React.FC<CyberCosmosProps> = ({ opacity = 0.8, paused = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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

    const starCount = 300;
    const stars: Array<{
      x: number;
      y: number;
      size: number;
      alpha: number;
      speed: number;
      color: string;
    }> = [];

    const colors = ['#FFFFFF', '#FFFFFF', '#FFFFFF', 'var(--cobalt)', '#FFFFFF', '#FFFFFF'];

    for (let i = 0; i < starCount; i++) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 2.2 + 0.3,
        alpha: Math.random() * 0.8 + 0.2,
        speed: Math.random() * 0.2 + 0.05,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }

    let angle = 0;

    const render = () => {
      if (!paused) {
        angle += 0.003;
      }
      ctx.clearRect(0, 0, width, height);

      // Deep cyber obsidian gradient background
      const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.5, 50, width * 0.5, height * 0.5, Math.max(width, height));
      bgGrad.addColorStop(0, '#090909');
      bgGrad.addColorStop(0.5, '#090909');
      bgGrad.addColorStop(1, '#090909');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Render glowing cyber nebula rings
      ctx.save();
      ctx.translate(width * 0.5, height * 0.5);
      ctx.rotate(angle);

      const nebulaGrad = ctx.createRadialGradient(0, 0, 50, 0, 0, Math.max(width, height) * 0.7);
      nebulaGrad.addColorStop(0, 'rgba(255,255,255, 0.15)');
      nebulaGrad.addColorStop(0.4, 'rgba(0,229,255, 0.12)');
      nebulaGrad.addColorStop(0.8, 'rgba(255,255,255, 0.06)');
      nebulaGrad.addColorStop(1, 'transparent');

      ctx.fillStyle = nebulaGrad;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(width, height) * 0.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Render drifting cyber stars
      stars.forEach((star) => {
        ctx.fillStyle = star.color;
        ctx.globalAlpha = star.alpha * opacity;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fill();

        if (!paused) {
          star.y -= star.speed;
          if (star.y < 0) {
            star.y = height;
            star.x = Math.random() * width;
          }
        }
      });

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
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
