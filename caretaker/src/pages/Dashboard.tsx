import ActivityFeed from '../components/ActivityFeed';
import Charts from '../components/Charts';
import { User } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Dashboard() {
  const patients = [
    { id: '1', name: 'Sarah K.', status: 'online', condition: 'ALS', typing: false },
    { id: '2', name: 'John D.', status: 'offline', condition: 'Stroke', typing: false },
    { id: '3', name: 'Michael R.', status: 'online', condition: 'ALS', typing: true },
  ];

  return (
    <div className="p-8 h-full flex flex-col">
      <header className="mb-8">
        <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
          System <span className="text-primary">Overview</span>
        </h1>
        <p className="text-text-dim mt-2 font-mono text-sm">Monitoring 3 active profiles</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {patients.map(p => (
          <Link to={`/patient/${p.id}`} key={p.id} className="block group">
            <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 hover:border-primary/60 hover:shadow-[0_0_20px_rgba(0,240,255,0.15)] transition-all cursor-pointer backdrop-blur-sm h-full relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full" style={{ backgroundColor: p.status === 'online' ? '#00f0ff' : '#4a5568' }}></div>
              
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center text-primary">
                    <User size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg">{p.name}</h3>
                    <p className="text-xs text-text-dim font-mono">{p.condition}</p>
                  </div>
                </div>
                <div className={`px-2 py-1 rounded text-xs font-mono ${p.status === 'online' ? 'bg-primary/20 text-primary' : 'bg-gray-800 text-gray-400'}`}>
                  {p.status.toUpperCase()}
                </div>
              </div>
              
              {p.typing && (
                <div className="mt-4 flex items-center gap-2">
                  <div className="flex gap-1">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"></div>
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                    <div className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  </div>
                  <span className="text-xs text-text-dim font-mono">Typing via face tracker...</span>
                </div>
              )}
            </div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 min-h-0">
        <ActivityFeed />
        <Charts />
      </div>
    </div>
  );
}
