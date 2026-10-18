// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';
import sitemap, { ChangeFreqEnum } from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://saveflick.com',
  trailingSlash: 'never',

  adapter: vercel({
    // ffmpeg-static resolves its binary at runtime, so file tracing can miss it.
    includeFiles: [`./node_modules/ffmpeg-static/ffmpeg${process.platform === 'win32' ? '.exe' : ''}`],
    // Downloads stream through the function, so give long Facebook HD merges room to finish.
    maxDuration: 300,
  }),

  fonts: [
    {
      name: 'Geist',
      cssVariable: '--font-geist',
      provider: fontProviders.google(),
      weights: [400, 500, 600],
      styles: ['normal'],
      fallbacks: ['Inter', 'Arial', 'sans-serif'],
    },
    {
      name: 'Geist Mono',
      cssVariable: '--font-geist-mono',
      provider: fontProviders.google(),
      weights: [400, 500],
      styles: ['normal'],
      fallbacks: ['JetBrains Mono', 'ui-monospace', 'monospace'],
    },
  ],

  vite: {
    plugins: [tailwindcss()],
  },

  integrations: [
    sitemap({
      serialize(item) {
        const path = new URL(item.url).pathname;
        if (path === '/') {
          item.changefreq = ChangeFreqEnum.WEEKLY;
          item.priority = 1.0;
        } else if (path.endsWith('-downloader')) {
          item.changefreq = ChangeFreqEnum.WEEKLY;
          item.priority = 0.9;
        } else if (path === '/how-to-download') {
          item.changefreq = ChangeFreqEnum.MONTHLY;
          item.priority = 0.7;
        } else {
          item.changefreq = ChangeFreqEnum.YEARLY;
          item.priority = 0.3;
        }
        return item;
      },
    }),
  ],
});
