// Routes for a player career (§13.4). League pages read `viewer(l)`, so they work unchanged.
import { HashRouter, Route, Routes } from 'react-router-dom';
import { GamePage } from '../GamePage';
import { History, Leaders, Schedule, Standings } from '../LeaguePages';
import { PowerRankings } from '../PowerRankings';
import { Roster } from '../Roster';
import { TeamSchedule } from '../TeamPages';
import { CareerDepth } from './CareerDepth';
import { CareerHome } from './CareerHome';
import { CareerLayout } from './CareerLayout';
import { MyPlayer } from './MyPlayer';
import { SportPage } from '../../sport-page';

export function CareerApp() {
  return (
    <HashRouter>
      <CareerLayout>
        <CareerRoutes />
      </CareerLayout>
    </HashRouter>
  );
}

/** Every page of a player career. */
export function CareerRoutes() {
  return (
    <Routes>
      <Route path="/" element={<CareerHome />} />
      <Route path="/play" element={<SportPage page="CareerGame" />} />
      <Route path="/me" element={<MyPlayer />} />
      <Route path="/depth" element={<CareerDepth />} />
      <Route path="/team/:teamId" element={<Roster />} />
      <Route path="/team/:teamId/outlook" element={<Roster />} />
      <Route path="/team/:teamId/schedule" element={<TeamSchedule />} />
      <Route path="/team/:teamId/stats" element={<SportPage page="TeamStats" />} />
      <Route path="/game/:id" element={<GamePage />} />
      <Route path="/schedule" element={<Schedule />} />
      <Route path="/standings" element={<Standings />} />
      <Route path="/power" element={<PowerRankings />} />
      <Route path="/leaders" element={<Leaders />} />
      <Route path="/history" element={<History />} />
      <Route path="*" element={<CareerHome />} />
    </Routes>
  );
}
