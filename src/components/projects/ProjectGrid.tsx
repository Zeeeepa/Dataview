
import React from 'react';
import { Project, ProjectList } from '../../../types';
import { ProjectCard } from './ProjectItems';
import { motion, AnimatePresence } from 'framer-motion';

interface ProjectGridProps {
    projects: Project[];
    allLists: ProjectList[];
    repoListMembership: Record<string, string[]>;
    onDelete: (project: Project) => void;
    onAddToList: (projectId: string, listId: string) => Promise<void>;
    onRemoveFromList: (projectId: string, listId: string) => Promise<void>;
    onClick: (project: Project) => void;
    onShowDiff: (project: Project) => void;
    onSelectUser: (username: string) => void;
    activeListColor?: string;
    checkingForkStatus: Set<string>;
    isGrouped?: boolean;
    onIndexProject?: (project: Project) => void;
    onShowModules?: (project: Project) => void;
}

const ProjectGrid: React.FC<ProjectGridProps> = ({ 
    projects, allLists, repoListMembership, onDelete, onAddToList, onRemoveFromList, onClick, onShowDiff, onSelectUser, activeListColor, checkingForkStatus, isGrouped, onIndexProject, onShowModules 
}) => {
    
    if (isGrouped) {
        const grouped: Record<string, Project[]> = {};
        const listColorMap: Record<string, string> = {};
        
        allLists.forEach(l => {
            grouped[l.id] = [];
            listColorMap[l.id] = l.color;
        });
        grouped['unassigned'] = [];

        projects.forEach(p => {
            const listIds = repoListMembership[p.id];
            if (!listIds || listIds.length === 0) {
                grouped['unassigned'].push(p);
            } else {
                const firstListId = listIds.find(id => grouped[id]);
                if (firstListId) {
                    grouped[firstListId].push(p);
                } else {
                    grouped['unassigned'].push(p);
                }
            }
        });

        const nonEmptyGroups = Object.entries(grouped).filter(([_, groupProjects]) => groupProjects.length > 0);
        
        const sortedGroups = nonEmptyGroups.sort(([idA], [idB]) => {
            if (idA === 'unassigned') return 1;
            if (idB === 'unassigned') return -1;
            return 0;
        });
        
        return (
            <div className="space-y-8">
                {sortedGroups.map(([listId, groupProjects]) => {
                    const listName = listId === 'unassigned' ? 'Unassigned' : allLists.find(l => l.id === listId)?.name || 'Unknown List';
                    const color = listId === 'unassigned' ? '#8B949E' : listColorMap[listId];

                    return (
                        <div key={listId}>
                            <h3 className="text-lg font-semibold text-text-primary mb-4 border-b border-border-color pb-2 flex items-center gap-2">
                                <span style={{ backgroundColor: color }} className="w-3 h-3 rounded-full border border-white/10"></span>
                                {listName}
                                <span className="text-xs text-text-secondary font-normal ml-2">({groupProjects.length})</span>
                            </h3>
                            <motion.div 
                                layout
                                className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4"
                            >
                                <AnimatePresence>
                                     {groupProjects.map((project, index) => (
                                        <ProjectCard
                                            key={project.id}
                                            project={project}
                                            index={index}
                                            allLists={allLists}
                                            repoListMembership={repoListMembership[project.id] || []}
                                            onDelete={onDelete}
                                            onAddToList={onAddToList}
                                            onRemoveFromList={onRemoveFromList}
                                            onClick={onClick}
                                            onShowDiff={onShowDiff}
                                            onSelectUser={onSelectUser}
                                            activeListColor={listId !== 'unassigned' ? color : undefined}
                                            isCheckingForkStatus={checkingForkStatus.has(project.id)}
                                            onIndexProject={onIndexProject}
                                            onShowModules={onShowModules}
                                        />
                                    ))}
                                </AnimatePresence>
                            </motion.div>
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <motion.div 
            layout
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4"
        >
            <AnimatePresence>
                {projects.map((project, index) => (
                    <ProjectCard
                        key={project.id}
                        project={project}
                        index={index}
                        allLists={allLists}
                        repoListMembership={repoListMembership[project.id] || []}
                        onDelete={onDelete}
                        onAddToList={onAddToList}
                        onRemoveFromList={onRemoveFromList}
                        onClick={onClick}
                        onShowDiff={onShowDiff}
                        onSelectUser={onSelectUser}
                        activeListColor={activeListColor}
                        isCheckingForkStatus={checkingForkStatus.has(project.id)}
                        onIndexProject={onIndexProject}
                        onShowModules={onShowModules}
                    />
                ))}
            </AnimatePresence>
        </motion.div>
    );
};

export default ProjectGrid;
