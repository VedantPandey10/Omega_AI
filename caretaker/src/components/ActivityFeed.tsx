import { useEffect, useState, useRef } from 'react';
import { AlertCircle, MessageSquare, Activity } from 'lucide-react';

interface Event {
  id: string;
  type: 'message' | 'alert' | 'status';
  patient: string;
  content: string;
  time: string;
}

export default function ActivityFeed() {
  const [events] = useState<Event[]>([
    { id: '1', type: 'status', patient: 'Sarah K.', content: 'System connected', time: 'Just now' },
    { id: '2', type: 'message', patient: 'John D.', content: 'Can I have some water?', time: '2m ago' },
    { id: '3', type: 'alert', patient: 'Sarah K.', content: 'High fatigue detected', time: '15m ago' },
  ]);
  
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Scroll to bottom when new events arrive
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [events]);

  const getIcon = (type: string) => {
    switch(type) {
      case 'alert': return <AlertCircle size={16} className="text-[#ff4b4b]" />;
      case 'message': return <MessageSquare size={16} className="text-primary" />;
      default: return <Activity size={16} className="text-text-dim" />;
    }
  };

  return (
    <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 h-[400px] flex flex-col backdrop-blur-sm">
      <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
        <Activity size={16} /> Live Feed
      </h3>
      
      <div className="flex-1 overflow-y-auto space-y-4 pr-2">
        {events.map((evt) => (
          <div key={evt.id} className="flex gap-3 group">
            <div className="mt-1">{getIcon(evt.type)}</div>
            <div className="flex-1">
              <div className="flex justify-between items-baseline">
                <span className="font-mono text-xs text-text-main font-bold">{evt.patient}</span>
                <span className="font-mono text-[10px] text-text-dim">{evt.time}</span>
              </div>
              <p className="text-sm text-text-dim mt-1 group-hover:text-text-main transition-colors">
                {evt.content}
              </p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
