'use client';

import dynamic from 'next/dynamic';

const AirStrings = dynamic(() => import('../components/AirStrings'), { ssr: false });

export default function Home() {
  return <AirStrings />;
}
