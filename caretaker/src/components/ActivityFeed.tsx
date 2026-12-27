import { useEffect, useRef } from 'react';
import { Activity, AlertCircle, MessageSquare } from 'lucide-react';
import type { ActivityEvent } from '../types/demo';

interface ActivityFeedProps {
  events: ActivityEvent[];
}

export default function ActivityFeed({ events }: ActivityFeedProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [events]);

  const getIcon = (type: ActivityEvent['type']) => {
    switch (type) {
      case 'alert':
        return <AlertCircle size={16} className="text-[#ff4b4b]" />;
      case 'message':
        return <MessageSquare size={16} className="text-primary" />;
      default:
        return <Activity size={16} className="text-text-dim" />;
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
              <p className="text-sm text-text-dim mt-1 group-hover:text-text-main transition-colors">{evt.content}</p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
