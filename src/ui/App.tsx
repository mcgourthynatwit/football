import { HashRouter, Route, Routes } from 'react-router-dom';
import { useStore } from '../store/store';
import { Layout } from './components/Layout';
import { CareerApp } from './pages/career/CareerApp';
import { Dashboard } from './pages/Dashboard';
import { DraftRoom, Scouting } from './pages/Draft';
import { FreeAgency } from './pages/FreeAgency';
import { GamePage } from './pages/GamePage';
import { GamePlanPage } from './pages/GamePlan';
import { OwnerFinances, OwnerGameDay, OwnerStadium } from './pages/Owner';
import { CapPage, FiredPage, History, Leaders, Schedule, SettingsPage, Standings } from './pages/LeaguePages';
import { PowerRankings } from './pages/PowerRankings';
import { DepthChart, Roster } from './pages/Roster';
import { CoachRankingsPage, StaffPage, TeamStaff } from './pages/Staff';
import { StartScreen } from './pages/StartScreen';
import { TeamSchedule } from './pages/TeamPages';
import { TeamStats } from './pages/TeamStats';
import { TradeCenter } from './pages/Trade';
import { Watch } from './pages/Watch';

export function App() {
  const hasLeague = useStore((s) => s.league !== null);
  const playerMode = useStore((s) => s.league?.mode === 'player');
  const ownerMode = useStore((s) => s.league?.mode === 'owner' && !!s.league.owner);
  if (!hasLeague) return <StartScreen />;
  if (playerMode) return <CareerApp />;
  return (
    <HashRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/roster" element={<Roster />} />
          <Route path="/team/:teamId" element={<Roster />} />
          <Route path="/team/:teamId/outlook" element={<Roster />} />
          <Route path="/team/:teamId/schedule" element={<TeamSchedule />} />
          <Route path="/team/:teamId/stats" element={<TeamStats />} />
          <Route path="/team/:teamId/staff" element={<TeamStaff />} />
          <Route path="/depth" element={<DepthChart />} />
          <Route path="/plan" element={<GamePlanPage />} />
          <Route path="/staff" element={<StaffPage />} />
          <Route path="/coaches" element={<CoachRankingsPage />} />
          <Route path="/watch" element={<Watch />} />
          <Route path="/game/:id" element={<GamePage />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/standings" element={<Standings />} />
          <Route path="/power" element={<PowerRankings />} />
          <Route path="/team-stats" element={<TeamStats />} />
          <Route path="/scouting" element={<Scouting />} />
          <Route path="/draft" element={<DraftRoom />} />
          <Route path="/fa" element={<FreeAgency />} />
          <Route path="/trade" element={<TradeCenter />} />
          <Route path="/cap" element={<CapPage />} />
          <Route path="/leaders" element={<Leaders />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/fired" element={<FiredPage />} />
          {ownerMode && (
            <>
              <Route path="/owner" element={<OwnerFinances />} />
              <Route path="/owner/gameday" element={<OwnerGameDay />} />
              <Route path="/owner/stadium" element={<OwnerStadium />} />
            </>
          )}
        </Routes>
      </Layout>
    </HashRouter>
  );
}
