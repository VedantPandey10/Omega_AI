import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, User, Activity, Clock, FileText } from 'lucide-react';

export default function PatientDetail() {
  const { id } = useParams();
  
  return (
    <div className="p-8 h-full flex flex-col">
      <header className="mb-8">
        <Link to="/dashboard" className="inline-flex items-center gap-2 text-primary hover:text-text-main transition-colors font-mono text-sm mb-4">
          <ArrowLeft size={16} /> Back to Dashboard
        </Link>
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main flex items-center gap-3">
              <User className="text-primary" size={32} />
              Sarah K.
            </h1>
            <p className="text-text-dim mt-2 font-mono text-sm">ID: {id} • ALS • Joined Jan 2026</p>
          </div>
          <div className="flex gap-3">
            <button className="px-4 py-2 border border-primary text-primary hover:bg-primary hover:text-bg-deep rounded font-mono text-sm transition-colors">
              Send Message
            </button>
            <button className="px-4 py-2 bg-primary text-bg-deep hover:shadow-[0_0_15px_rgba(0,240,255,0.4)] rounded font-mono text-sm transition-all font-bold">
              Emergency Override
            </button>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-3 gap-6 flex-1 min-h-0">
        <div className="col-span-2 flex flex-col gap-6">
          <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 flex-1">
            <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
              <Activity size={16} /> Live Tracking Status
            </h3>
            <div className="aspect-video bg-black rounded border border-gray-800 flex items-center justify-center relative overflow-hidden">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(0,240,255,0.1)_0%,transparent_100%)]"></div>
              <div className="text-center">
                <div className="w-16 h-16 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto mb-4"></div>
                <p className="font-mono text-primary animate-pulse">RECEIVING SENSOR DATA...</p>
              </div>
            </div>
          </div>
        </div>

        <div className="col-span-1 flex flex-col gap-6">
          <div className="bg-bg-panel border border-primary/20 rounded-lg p-5">
            <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
              <Clock size={16} /> Recent Activity
            </h3>
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="border-l-2 border-primary/50 pl-3">
                  <p className="text-xs text-text-dim font-mono mb-1">10:{45 - i*5} AM</p>
                  <p className="text-sm">Completed typing session (45 words)</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 flex-1">
            <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
              <FileText size={16} /> Notes
            </h3>
            <textarea 
              className="w-full h-full min-h-[100px] bg-transparent border border-gray-800 rounded p-3 text-sm focus:border-primary focus:outline-none resize-none"
              placeholder="Add clinical notes here..."
              defaultValue="Patient reports slight neck stiffness after 30 min of tracker use. Recommend adjusting camera angle."
            />
          </div>
        </div>
      </div>
    </div>
  );
}
