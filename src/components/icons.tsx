
import React from 'react';
import { 
  GitBranch, 
  Github, 
  Search, 
  Clock, 
  X, 
  Plus, 
  Check, 
  Trash2, 
  Users, 
  Lock, 
  MoreVertical, 
  Tag, 
  Database, 
  FileText, 
  FolderOpen, 
  Folder, 
  Box, 
  Code, 
  BookOpen, 
  Info, 
  GitFork, 
  Sparkles, 
  Send, 
  Settings, 
  Eye, 
  EyeOff, 
  Copy, 
  CheckCircle2, 
  XCircle, 
  ShieldCheck, 
  ShieldAlert, 
  RefreshCw, 
  ChevronDown, 
  ChevronUp, 
  ChevronRight, 
  Layers,
  ChevronsDown,
  ChevronsUp,
  ExternalLink
} from 'lucide-react';

// Re-export Lucide icons with aliases to match existing usage
export const GitIcon = GitBranch;
export const GithubIcon = Github;
export const SearchIcon = Search;
export const ClockIcon = Clock;
export const XIcon = X;
export const PlusIcon = Plus;
export const CheckIcon = Check;
export const TrashIcon = Trash2;
export const UsersIcon = Users;
export const LockIcon = Lock;
export const DotsVerticalIcon = MoreVertical;
export const TagIcon = Tag;
export const DatabaseIcon = Database;
export const DocumentIcon = FileText;
export const FolderOpenIcon = FolderOpen;
export const FolderIcon = Folder;
export const CubeIcon = Box;
export const CodeIcon = Code;
export const BookOpenIcon = BookOpen;
export const InformationCircleIcon = Info;
export const RepoForkedIcon = GitFork;
export const SparklesIcon = Sparkles;
export const PaperAirplaneIcon = Send;
export const SettingsIcon = Settings;
export const EyeIcon = Eye;
export const EyeSlashIcon = EyeOff;
export const ClipboardCopyIcon = Copy;
export const CheckCircleIcon = CheckCircle2;
export const XCircleIcon = XCircle;
export const ShieldCheckIcon = ShieldCheck;
export const ShieldExclamationIcon = ShieldAlert;
export const SyncIcon = RefreshCw;
export const ChevronDownIcon = ChevronDown;
export const ChevronUpIcon = ChevronUp;
export const ChevronRightIcon = ChevronRight;
export const LayersIcon = Layers;
export const ExpandAllIcon = ChevronsDown;
export const CollapseAllIcon = ChevronsUp;
export const ExternalLinkIcon = ExternalLink;

// Custom Icons that Lucide doesn't have or where specific branding is needed

export const SupabaseIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24" {...props}>
     <path d="M21.362 9.354H12.52l8.166-8.61C20.964.438 20.656 0 20.216 0h-8.733c-.393 0-.756.216-.93.553L4.526 12.256c-.285.553.113 1.208.732 1.208h8.842l-8.167 9.78c-.278.307.03.756.47.756h8.733c.393 0 .756-.216.93-.553l6.028-12.902c.284-.54-.113-1.191-.732-1.191z"/>
  </svg>
);
