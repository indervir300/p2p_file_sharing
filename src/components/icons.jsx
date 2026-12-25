import {
  File, FileArchive, FileAudio, FileCode, FileImage, FileText, FileVideo, Folder, Laptop, Smartphone, Tablet,
} from 'lucide-react';
import { fileKind } from '@/utils/format';

export function Logo({ className = 'size-7' }) {
  return (
    <svg viewBox="6 3 20 26" className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M16 4.500c-.5 0-8.500 8.800-8.500 14.500a8.500 8.500 0 0 0 17 0c0-5.700-8-14.500-8.500-14.500Zm0 11.300a2.700 2.700 0 0 0-1.300 5.070l-.7 3.330h4l-.7-3.330A2.700 2.700 0 0 0 16 15.800Z" />
    </svg>
  );
}

export function DeviceIcon({ name = '', size = 18 }) {
  const Icon = /iphone|android|phone/i.test(name) ? Smartphone : /ipad|tablet/i.test(name) ? Tablet : Laptop;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

const KINDS = {
  image: [FileImage, 'text-[#8250df] dark:text-[#bc8cff]'],
  video: [FileVideo, 'text-[#bf3989] dark:text-[#f778ba]'],
  audio: [FileAudio, 'text-[#bc4c00] dark:text-[#f0883e]'],
  pdf: [FileText, 'text-[#cf222e] dark:text-[#ff7b72]'],
  archive: [FileArchive, 'text-[#8a5b00] dark:text-[#d9a429]'],
  text: [FileText, 'text-link'],
  code: [FileCode, 'text-ok'],
  file: [File, 'text-muted'],
};

export function FileIcon({ name, mime, folder, size = 20 }) {
  const [Icon, color] = folder ? [Folder, 'text-link'] : KINDS[fileKind(name, mime)];
  return <Icon size={size} strokeWidth={1.75} className={`shrink-0 ${color}`} aria-hidden="true" />;
}
