import {useEffect} from 'react';
import {Screens} from './components/Screens';
import {Closing, Fits, Header, Hero, Rules, Safety, Telegram} from './components/Sections';
import {TradingDay} from './components/TradingDay';
import {useReducedMotion} from './hooks/useReducedMotion';
import {startScroll} from './lib/scroll';

export default function App() {
  const reduced = useReducedMotion();
  useEffect(() => startScroll(reduced), [reduced]);

  return (
    <>
      <Header />
      <main>
        <Hero />
        <TradingDay />
        <Rules />
        <Fits />
        <Screens />
        <Telegram />
        <Safety />
      </main>
      <Closing />
    </>
  );
}
