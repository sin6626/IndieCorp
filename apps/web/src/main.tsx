import '@fontsource-variable/ibm-plex-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/index.css';
import { LucideProvider } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { AppRoutes } from './app/routes.tsx';
import { bootstrap } from './core/index.ts';
import { TooltipProvider } from './ui/Tooltip.tsx';

bootstrap();

const root = document.getElementById('root');
if (!root) throw new Error('index.html 缺少 #root');

createRoot(root).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LucideProvider size={16} strokeWidth={1.5} nonScalingStroke>
        <TooltipProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </TooltipProvider>
      </LucideProvider>
    </MotionConfig>
  </StrictMode>,
);
