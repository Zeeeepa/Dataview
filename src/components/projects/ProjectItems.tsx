
import React, { useState, useRef, useEffect } from 'react';
import { Project, ProjectList } from '../../../types';
import { toRgba } from '../../utils/colorUtils';
import { TrashIcon, LockIcon, DotsVerticalIcon, CheckIcon, RepoForkedIcon, CubeIcon, SparklesIcon, DocumentIcon, CodeIcon, DatabaseIcon, FolderIcon, FolderOpenIcon } from '../icons';
import { timeAgo, formatBytes, formatNumber, cn } from '../../utils/formatters';
import { LoadingSpinner } from '../Shared';
import { motion } from 'framer-motion';

// --- Shared Types & Helpers ---
interface ProjectItemProps {
  project: Project;
  allLists: ProjectList[];
  repoListMembership: string[];
  onDelete: (project: Project) => void;
  onAddToList: (projectId: string, listId: string) => Promise<void>;
  onRemoveFromList: (projectId: string, listId: string) => Promise<void>;
  onClick: (project: Project) => void;
  onShowDiff: (project: Project) => void;
  onSelectUser: (username: string) => void;
  onIndexProject?: (project: Project) => void;
  isCheckingForkStatus: boolean;
  activeListColor?: string; 
  index?: number; 
  onShowModules?: (project: Project) => void;
}

const renderForkSyncBubble = (
    project: Project,
    isCheckingForkStatus: boolean,
    onShowDiff: (p: Project) => void
) => {
    const meta = project.githubMetadata;
    if (!meta || !meta.isFork) return null;
    
    if (isCheckingForkStatus) {
      return <LoadingSpinner className="w-4 h-4 text-text-secondary" />;
    }

    const commitsBehind = meta.syncInfo?.behindBy ?? 0;
    const syncStatus = meta.syncInfo?.status;

    if (commitsBehind > 0) {
      return (
        <button
          onClick={(e) => { e.stopPropagation(); onShowDiff(project); }}
          className="min-w-[16px] h-4 flex items-center justify-center px-1 rounded-full text-[10px] font-bold bg-amber-400 text-black hover:scale-110 transition-transform shadow-sm"
          title={`${commitsBehind} commits behind parent. Click for details.`}
        >
          {commitsBehind}
        </button>
      );
    }
    
    if (commitsBehind === 0 && syncStatus === 'ok') {
      return (
        <button
          onClick={(e) => { e.stopPropagation(); onShowDiff(project); }}
          className="w-4 h-4 flex items-center justify-center rounded-full bg-emerald-500 text-black hover:scale-110 transition-transform shadow-sm"
          title="Up to date. Click for details."
        >
          <CheckIcon className="w-3 h-3" />
        </button>
      );
    }

    return null;
};

const renderGrowthBubble = (recentChanges: number | undefined) => {
    // Default to 0 if undefined to ensure it always renders
    const val = recentChanges || 0;
    const isPositive = val > 0;
    const isZero = val === 0;
    const text = formatNumber(Math.abs(val));
    
    return (
        <div 
            title={`${isPositive ? '+' : (val < 0 ? '-' : '')}${Math.abs(val).toLocaleString()} lines (net) in last 30 days`}
            className={cn(
                "flex items-center justify-center px-1.5 py-0.5 rounded-full text-white text-[9px] font-bold shadow-sm min-w-[32px] transition-transform hover:scale-105 cursor-help",
                isPositive ? "bg-emerald-500" : (isZero ? "bg-text-secondary/50" : "bg-rose-500")
            )}
        >
            {isPositive ? '+' : (val < 0 ? '-' : '')}{text}
        </div>
    );
};

const renderForkMonthlyBubble = (forkMonthlyNetChange: number | undefined, onClick?: () => void) => {
    if (forkMonthlyNetChange === undefined) return null; // Keep optional for forks logic
    const isPositive = forkMonthlyNetChange > 0;
    const val = Math.abs(forkMonthlyNetChange);
    const text = formatNumber(val);
    const Bubble = onClick ? 'button' : 'div';
    
    return (
        <Bubble
            title={`${isPositive ? '+' : '-'}${val.toLocaleString()} lines (net) from upstream in last 30 days`}
            className={cn(
                "flex items-center justify-center px-1.5 py-0.5 rounded-full text-white text-[9px] font-bold shadow-sm min-w-[32px] transition-transform hover:scale-105",
                onClick ? "cursor-pointer" : "cursor-help",
                isPositive ? "bg-blue-500" : "bg-orange-500"
            )}
            onClick={onClick ? (e: any) => { e.stopPropagation(); onClick(); } : undefined}
        >
            {isPositive ? '+' : '-'}{text}
        </Bubble>
    );
};

const getLogarithmicFactor = (value: number, min: number, max: number) => {
    if (value <= min) return 0;
    if (value >= max) return 1;
    const minLog = Math.log(min || 1);
    const maxLog = Math.log(max);
    const valLog = Math.log(value);
    return (valLog - minLog) / (maxLog - minLog);
};

const getVibrantColor = (value: number, min: number, max: number, type: 'loc' | 'size' | 'files') => {
    const factor = getLogarithmicFactor(value, min, max);
    const saturation = 30 + (factor * 70); 
    const lightness = 85 - (factor * 35);
    let hue = 0;
    if (type === 'loc') hue = 150 + (factor * 180); 
    else if (type === 'size') hue = 210 + (factor * 180);
    else hue = 180 - (factor * 120);
    return `hsl(${hue % 360}, ${Math.round(saturation)}%, ${Math.round(lightness)}%)`;
};

const getTimeColor = (dateStr: string) => {
    if (!dateStr) return 'text-text-secondary/50';
    const days = (new Date().getTime() - new Date(dateStr).getTime()) / (1000 * 3600 * 24);
    if (days < 1) return 'text-emerald-400 font-bold';
    if (days < 7) return 'text-emerald-500 font-medium';
    if (days < 30) return 'text-blue-400';
    if (days < 90) return 'text-amber-400';
    return 'text-text-secondary'; 
};

export const ProjectCard: React.FC<ProjectItemProps> = ({ 
  project, index = 0, allLists, repoListMembership, onDelete, onAddToList, onRemoveFromList, onClick, onShowDiff, onSelectUser, activeListColor,
  isCheckingForkStatus, onIndexProject, onShowModules
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Check if click is in trigger button OR in the dropdown menu
      const clickedTrigger = menuRef.current && menuRef.current.contains(event.target as Node);
      const clickedDropdown = dropdownRef.current && dropdownRef.current.contains(event.target as Node);
      
      if (!clickedTrigger && !clickedDropdown) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  
  const meta = project.githubMetadata;
  if (!meta) return null;

  const isFork = meta.isFork;
  const parentRepoInfo = isFork ? (meta.parent || meta.source) : null;
  const displayOwner = parentRepoInfo ? parentRepoInfo.owner : meta.owner;
  const displayOwnerName = displayOwner.login || 'unknown';

  const repoLists = allLists.filter(list => repoListMembership.includes(list.id));
  const displayColor = activeListColor || (repoLists.length > 0 ? repoLists[0].color : undefined);
  
  const cardStyle = displayColor ? {
    background: `linear-gradient(135deg, ${toRgba(displayColor, 0.08)}, #161B22 40%)`,
    borderColor: toRgba(displayColor, 0.4),
  } : {};
  
  const renderStat = (value: string | number, style: React.CSSProperties, label: string) => (
    <div className="flex flex-col items-start leading-tight" style={style} title={label}>
        <span className="text-[11px] font-mono tracking-tighter font-semibold">{value}</span>
        <span className="text-[9px] opacity-60 uppercase" style={{ color: 'inherit' }}>{label}</span>
    </div>
  );
  
  const fileCount = project.fileCount ?? 0;
  const sizeInKb = meta.size ?? 0;
  const loc = project.totalLinesOfCode ?? 0;
  const recentChanges = project.recentLineChanges; // Pass undefined through to let bubble decide default
  const forkMonthlyNetChange = meta.forkMonthlyNetChange;
  const symbolCount = project.symbolIndex?.length || 0;

  const isIndexing = meta.analysis_status === 'indexing' || meta.analysis_status === 'queued' || meta.analysis_status === 'analyzing';
  const isEnhanced = meta.analysis_status === 'indexed';

  // Only show fork stats bubble if it's a fork and stats are available
  // If it's a fork, we prioritize the fork stats (Blue/Orange) over the generic code frequency (Green/Red)
  const showForkStats = isFork; 

  return (
    <motion.div 
        layout
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={() => onClick(project)} 
        // Raise Z-Index when menu is open so it floats above subsequent cards in the grid.
        style={{ ...cardStyle, zIndex: menuOpen ? 50 : 1 }}
        // Removed overflow-hidden to allow dropdown to display over the card boundary.
        className={cn("relative bg-secondary border border-border-color rounded-lg hover:border-accent/60 transition-all duration-200 cursor-pointer shadow-sm group/card flex flex-col h-32", isIndexing && "border-accent/30")}
    >
      <div className="flex flex-1 min-h-0">
        {/* Added rounded-l-lg manually to preserve corner shape since overflow-hidden was removed */}
        {/* Added overflow-hidden here to clip content like "days ago" within the sidebar */}
        <div className="w-16 shrink-0 bg-black/20 border-r border-border-color/30 flex flex-col justify-between p-1.5 py-2 text-center rounded-l-lg overflow-hidden">
             <div className="flex flex-col gap-1.5">
                {renderStat(formatNumber(fileCount), { color: getVibrantColor(fileCount, 10, 10000, 'files') }, 'Files')}
                {renderStat(formatNumber(loc), { color: getVibrantColor(loc, 1000, 5000000, 'loc') }, 'LOC')}
                {renderStat(formatBytes((sizeInKb || 0) * 1024), { color: getVibrantColor(sizeInKb, 100, 1000000, 'size') }, 'Size')}
             </div>
             {meta.pushedAt && (
                 <div className="mt-auto pt-1 border-t border-white/5">
                    <span className={`block text-[10px] whitespace-nowrap ${getTimeColor(meta.pushedAt)}`}>{timeAgo(meta.pushedAt)}</span>
                 </div>
             )}
        </div>

        <div className="flex-1 flex flex-col p-2 min-w-0 relative">
            <div className="flex justify-between items-start gap-2">
                 <div className="min-w-0 flex-1">
                     <div className="flex items-center gap-1.5">
                        {meta.isPrivate && <LockIcon className="w-2.5 h-2.5 text-text-secondary shrink-0" />}
                        <a 
                            href={meta.htmlUrl} 
                            target="_blank" 
                            rel="noopener noreferrer" 
                            className="font-bold text-xs text-accent truncate hover:underline block" 
                            title={meta.fullName}
                            onClick={e => e.stopPropagation()}
                        >
                            {project.name}
                        </a>
                     </div>
                     <button onClick={(e) => { e.stopPropagation(); onSelectUser(displayOwnerName); }} className="flex items-center gap-1 mt-0.5 hover:bg-tertiary rounded px-1 -ml-1 transition-colors">
                        <img src={displayOwner.avatar_url || null} alt={displayOwnerName} className="w-3 h-3 rounded-full opacity-80" />
                        <span className="text-[10px] text-text-secondary hover:text-text-primary truncate max-w-[80px]">{displayOwnerName}</span>
                     </button>
                 </div>
                 
                 <div className="flex items-center gap-1 shrink-0 z-10" ref={menuRef}>
                    {/* Conditionally render: If Fork, show Fork Stats. Else, show generic Growth. Avoids double bubbles. */}
                    {!showForkStats && renderGrowthBubble(recentChanges)}
                    {showForkStats && renderForkMonthlyBubble(forkMonthlyNetChange, () => onShowDiff(project))}
                    
                    {renderForkSyncBubble(project, isCheckingForkStatus, onShowDiff)}
                    
                    {/* Status Indicators */}
                    {isIndexing && <LoadingSpinner className="w-3 h-3 text-accent" />}
                    {isEnhanced && !isIndexing && (
                        <div title={`${symbolCount} symbols indexed`} className="flex items-center p-0.5">
                            <SparklesIcon className="w-3 h-3 text-amber-400 fill-amber-400/20" />
                            {symbolCount > 0 && <span className="text-[8px] text-amber-400 ml-0.5 font-bold">{formatNumber(symbolCount)}</span>}
                        </div>
                    )}
                    
                    <button onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }} className="p-0.5 text-text-secondary hover:text-text-primary opacity-0 group-hover/card:opacity-100 transition-opacity"><DotsVerticalIcon className="w-3.5 h-3.5" /></button>
                 </div>
            </div>
            <div className="mt-1.5 text-[10px] text-text-secondary leading-snug line-clamp-2 opacity-80">{project.description || 'No description provided.'}</div>
            <div className="mt-auto flex items-center gap-1 overflow-hidden pt-2">
                {repoLists.slice(0, 3).map(list => (
                  <span key={list.id} className="text-[9px] font-medium text-white px-1.5 py-0.5 rounded-[3px] shadow-sm truncate max-w-[60px]" style={{ backgroundColor: list.color }}>{list.name}</span>
                ))}
                {project.moduleCount !== undefined && project.moduleCount > 0 && (
                     <button onClick={(e) => { e.stopPropagation(); onShowModules && onShowModules(project); }} className="ml-auto text-[9px] bg-tertiary text-text-secondary border border-border-color px-1 rounded-sm flex items-center gap-0.5 hover:bg-accent/10 hover:text-accent hover:border-accent transition-colors" title={`${project.moduleCount} modules`}><CubeIcon className="w-2.5 h-2.5"/> {project.moduleCount}</button>
                )}
            </div>
             {menuOpen && (
                <div ref={dropdownRef} className="absolute top-6 right-0 w-80 max-h-[80vh] bg-tertiary border border-border-color rounded shadow-xl z-20 flex flex-col" onClick={e => e.stopPropagation()}>
                    <div className="p-1 overflow-y-auto custom-scrollbar">
                        <p className="px-2 py-1 text-[10px] font-bold text-text-secondary uppercase tracking-wider sticky top-0 bg-tertiary z-10">Lists</p>
                        {allLists.length === 0 && <p className="px-2 py-1 text-xs text-text-secondary italic">No lists available.</p>}
                        {allLists.map(list => {
                            const isAssigned = repoListMembership.includes(list.id);
                            return (
                                <button key={list.id} onClick={(e) => { e.stopPropagation(); isAssigned ? onRemoveFromList(project.id, list.id) : onAddToList(project.id, list.id); }} className="w-full text-left flex items-center justify-between px-2 py-1.5 text-xs text-text-primary hover:bg-accent/20 rounded">
                                    <div className="flex items-center truncate gap-2"><span style={{ backgroundColor: list.color }} className="w-2 h-2 rounded-full border border-white/10 shrink-0"></span><span className="truncate">{list.name}</span></div>
                                    {isAssigned && <CheckIcon className="w-3 h-3 text-accent shrink-0" />}
                                </button>
                            );
                        })}
                    </div>
                    <div className="border-t border-border-color my-1 shrink-0"></div>
                    <div className="p-1 shrink-0">
                        <button onClick={(e) => { e.stopPropagation(); onDelete(project); setMenuOpen(false); }} className="w-full text-left flex items-center px-3 py-1.5 text-xs text-danger hover:bg-danger/20"><TrashIcon className="w-3 h-3 mr-2" /> Delete Project</button>
                    </div>
                </div>
            )}
        </div>
      </div>
    </motion.div>
  );
};

export const ProjectListItem: React.FC<ProjectItemProps> = ({ 
  project, allLists, repoListMembership, onDelete, onAddToList, onRemoveFromList, onClick, onShowDiff, onSelectUser, isCheckingForkStatus, onIndexProject, onShowModules
}) => {
  const meta = project.githubMetadata;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  
  if (!meta) return null;
  const isFork = meta.isFork;
  const parentRepoInfo = isFork ? (meta.parent || meta.source) : null;
  const displayOwner = parentRepoInfo ? parentRepoInfo.owner : meta.owner;
  const displayOwnerName = displayOwner.login || 'unknown';

  const fileCount = project.fileCount ?? 0;
  const sizeInKb = meta.size ?? 0;
  const loc = project.totalLinesOfCode ?? 0;
  const recentChanges = project.recentLineChanges;
  const forkMonthlyNetChange = meta.forkMonthlyNetChange;
  const symbolCount = project.symbolIndex?.length || 0;

  // Only show fork stats bubble if it's a fork
  const showForkStats = isFork;

  return (
    <motion.div 
        layout 
        initial={{ opacity: 0 }} 
        animate={{ opacity: 1 }} 
        exit={{ opacity: 0 }} 
        onClick={() => onClick(project)} 
        // Raise Z-Index when menu is open so it floats above rows below it.
        style={{ zIndex: menuOpen ? 50 : 1 }}
        className="flex items-center gap-4 p-3 bg-secondary border border-transparent rounded-lg hover:bg-tertiary hover:border-border-color transition-colors duration-200 cursor-pointer group"
    >
        <button onClick={(e) => { e.stopPropagation(); onSelectUser(displayOwnerName); }} className="shrink-0 relative">
            <img src={displayOwner.avatar_url || null} alt={displayOwnerName} className="w-8 h-8 rounded-full hover:opacity-80 transition-opacity" />
             {isFork && <div className="absolute -bottom-1 -right-1 bg-secondary rounded-full p-0.5"><RepoForkedIcon className="w-3 h-3 text-text-secondary" /></div>}
        </button>
        <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
                 <a href={meta.htmlUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-text-primary hover:text-accent hover:underline truncate" onClick={e => e.stopPropagation()}>{project.name}</a>
                <span className="text-xs text-text-secondary opacity-50">by</span>
                <span className="text-xs text-text-secondary hover:text-text-primary cursor-pointer" onClick={(e) => { e.stopPropagation(); onSelectUser(displayOwnerName); }}>{displayOwnerName}</span>
                {meta.analysis_status === 'indexed' && (
                    <div title={`${symbolCount} symbols indexed`} className="flex items-center gap-0.5">
                        <SparklesIcon className="w-3 h-3 text-amber-400" />
                        <span className="text-[10px] text-text-secondary">{formatNumber(symbolCount)}</span>
                    </div>
                )}
                {project.moduleCount !== undefined && project.moduleCount > 0 && (
                     <button onClick={(e) => { e.stopPropagation(); onShowModules && onShowModules(project); }} className="ml-2 text-[9px] bg-tertiary text-text-secondary border border-border-color px-1.5 py-0.5 rounded-sm flex items-center gap-1 hover:bg-accent/10 hover:text-accent hover:border-accent transition-colors"><CubeIcon className="w-3 h-3"/> {project.moduleCount}</button>
                )}
            </div>
            <p className="text-xs text-text-secondary truncate mt-0.5">{project.description || 'No description'}</p>
        </div>
        <div className="hidden md:flex items-center gap-6 text-xs shrink-0">
            <div className="flex items-center gap-1.5" style={{ color: getVibrantColor(fileCount, 10, 10000, 'files') }}><DocumentIcon className="w-3.5 h-3.5" /><span className="w-12 truncate font-mono">{formatNumber(fileCount)}</span></div>
            <div className="flex items-center gap-1.5" style={{ color: getVibrantColor(loc, 1000, 5000000, 'loc') }}><CodeIcon className="w-3.5 h-3.5" /><span className="w-12 truncate font-mono">{formatNumber(loc)}</span></div>
            <div className="flex items-center gap-1.5" style={{ color: getVibrantColor(sizeInKb, 100, 1000000, 'size') }}><DatabaseIcon className="w-3.5 h-3.5" /><span className="w-16 truncate font-mono">{formatBytes((sizeInKb || 0) * 1024)}</span></div>
            <div className="w-24 text-right"><span className={`${getTimeColor(meta.pushedAt)} font-mono`}>{timeAgo(meta.pushedAt)}</span></div>
        </div>
        <div className="flex items-center gap-2 shrink-0 relative" ref={menuRef}>
            {/* Conditionally render bubbles */}
            {!showForkStats && renderGrowthBubble(recentChanges)}
            {showForkStats && renderForkMonthlyBubble(forkMonthlyNetChange, () => onShowDiff(project))}
            
            {renderForkSyncBubble(project, isCheckingForkStatus, onShowDiff)}
            <button onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }} className="p-1 rounded-full text-text-secondary hover:bg-primary group-hover:opacity-100 md:opacity-0 transition-opacity"><DotsVerticalIcon className="w-5 h-5" /></button>
            {menuOpen && (
                <div className="absolute top-full right-0 mt-1 w-80 max-h-[80vh] flex flex-col bg-tertiary border border-border-color rounded-md shadow-2xl z-20" onClick={e => e.stopPropagation()}>
                    <div className="p-1 overflow-y-auto custom-scrollbar">
                        <p className="px-2 py-1.5 text-xs font-semibold text-text-secondary sticky top-0 bg-tertiary z-10">Add to list</p>
                        {allLists.length === 0 && <p className="px-2 py-1 text-xs text-text-secondary italic">No lists available.</p>}
                        {allLists.map(list => {
                            const isAssigned = repoListMembership.includes(list.id);
                            return (
                                <button key={list.id} onClick={(e) => { e.stopPropagation(); isAssigned ? onRemoveFromList(project.id, list.id) : onAddToList(project.id, list.id); }} className="w-full text-left flex items-center justify-between px-2 py-1.5 text-sm text-text-primary rounded-md hover:bg-accent/20">
                                    <div className="flex items-center truncate gap-2"><span style={{ backgroundColor: list.color }} className="w-3 h-3 rounded-full shrink-0 border border-black/20"></span><span className="truncate">{list.name}</span></div>
                                    {isAssigned && <CheckIcon className="w-4 h-4 text-accent shrink-0" />}
                                </button>
                            );
                        })}
                    </div>
                    <div className="border-t border-border-color my-1 shrink-0"></div>
                    <div className="p-1 shrink-0">
                        <button onClick={(e) => { e.stopPropagation(); onDelete(project); setMenuOpen(false); }} className="w-full text-left flex items-center px-2 py-1.5 text-sm text-danger rounded-md hover:bg-danger/20"><TrashIcon className="w-4 h-4 mr-2" /> Delete</button>
                    </div>
                </div>
            )}
        </div>
    </motion.div>
  );
};