import React, { useEffect, useRef } from 'react';

export const GreenGalaxy: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let mouseX = -1000;
    let mouseY = -1000;

    const handleMouseMove = (e: MouseEvent) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    };
    window.addEventListener('mousemove', handleMouseMove);

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    // Fog particle class for volumetric green mist
    class FogParticle {
      x: number;
      y: number;
      radius: number;
      vx: number;
      vy: number;
      alpha: number;

      constructor(width: number, height: number) {
        this.x = Math.random() * width;
        this.y = Math.random() * height;
        this.radius = Math.random() * 250 + 100;
        this.vx = (Math.random() - 0.5) * 0.2;
        this.vy = (Math.random() - 0.5) * 0.2;
        this.alpha = Math.random() * 0.15 + 0.05;
      }

      update(width: number, height: number) {
        this.x += this.vx;
        this.y += this.vy;
        if (this.x < -this.radius) this.x = width + this.radius;
        if (this.x > width + this.radius) this.x = -this.radius;
        if (this.y < -this.radius) this.y = height + this.radius;
        if (this.y > height + this.radius) this.y = -this.radius;
      }

      draw(context: CanvasRenderingContext2D) {
        context.save();
        context.globalAlpha = this.alpha;
        const grad = context.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.radius);
        grad.addColorStop(0, 'rgba(255,255,255, 0.35)');
        grad.addColorStop(0.5, 'rgba(255,255,255, 0.15)');
        grad.addColorStop(1, 'transparent');
        context.fillStyle = grad;
        context.beginPath();
        context.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
    }

    // Glowing particle class for floating sparks with mouse reactivity
    class Spark {
      x: number;
      y: number;
      size: number;
      speedY: number;
      speedX: number;
      alpha: number;
      pulse: number;
      baseSize: number;

      constructor(width: number, height: number) {
        this.x = Math.random() * width;
        this.y = Math.random() * height;
        this.size = Math.random() * 2.5 + 0.8;
        this.baseSize = this.size;
        this.speedY = -(Math.random() * 0.4 + 0.1);
        this.speedX = (Math.random() - 0.5) * 0.3;
        this.alpha = Math.random() * 0.8 + 0.2;
        this.pulse = Math.random() * 0.03 + 0.01;
      }

      update(width: number, height: number, mX: number, mY: number) {
        this.x += this.speedX;
        this.y += this.speedY;

        // Mouse interaction: gentle repulsion & glow enhancement
        const dx = this.x - mX;
        const dy = this.y - mY;
        const dist = Math.hypot(dx, dy);
        let boostAlpha = 0;

        if (dist < 120) {
          const angle = Math.atan2(dy, dx);
          const force = (120 - dist) / 120;
          this.x += Math.cos(angle) * force * 3;
          this.y += Math.sin(angle) * force * 3;
          boostAlpha = force * 0.5;
          this.size = this.baseSize + force * 2;
        } else {
          if (this.size > this.baseSize) this.size -= 0.1;
        }

        if (this.y < 0) {
          this.y = height + 10;
          this.x = Math.random() * width;
        }
        if (this.x < 0) this.x = width;
        if (this.x > width) this.x = 0;
        this.alpha += Math.sin(Date.now() * this.pulse) * 0.02 + boostAlpha;
      }

      draw(context: CanvasRenderingContext2D) {
        context.save();
        context.globalAlpha = Math.max(0.1, Math.min(1, this.alpha));
        context.fillStyle = '#FFFFFF';
        context.shadowBlur = 15;
        context.shadowColor = '#FFFFFF';
        context.beginPath();
        context.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
    }

    const fogParticles: FogParticle[] = Array.from({ length: 12 }, () => new FogParticle(canvas.width, canvas.height));
    const sparks: Spark[] = Array.from({ length: 80 }, () => new Spark(canvas.width, canvas.height));

    const draw = () => {
      ctx.fillStyle = '#090909';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      fogParticles.forEach(fog => {
        fog.update(canvas.width, canvas.height);
        fog.draw(ctx);
      });

      sparks.forEach(spark => {
        spark.update(canvas.width, canvas.height, mouseX, mouseY);
        spark.draw(ctx);
      });

      animationFrameId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
};
