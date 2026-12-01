import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'HAAS · BML Munjal University Hostel Allocation',
    short_name: 'BMU Hostels',
    description: 'Pick your hostel room in real time, follow requests and complaints, and tour the hostels.',
    id: '/',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#fbfaf7',
    theme_color: '#16203a',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'My room', url: '/my-room', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Complaints', url: '/complaints', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Virtual tour', url: '/tour', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
