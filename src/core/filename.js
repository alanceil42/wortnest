// The backup file's name, by xxl-scorer's rules: {date} becomes the local date, characters a
// file system refuses become "-", at most 100 characters, ".json". An empty or unusable pattern
// gives Wortnest's default.

import { DEFAULT_FILE_NAME } from './records.js';

export const FILE_NAME_MAX = 100;

/**
 * @param {string} pattern the setting ('' for the default)
 * @param {Date} [d]
 */
export function backupFileName(pattern, d = new Date()) {
	const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const make = p => p.replaceAll('{date}', date)
		.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-')
		.replace(/\.json$/i, '')
		.slice(0, FILE_NAME_MAX)
		// a leading dot hides the file; trailing dots and spaces Windows drops
		.replace(/^[\s.]+|[\s.]+$/g, '');
	const base = make(typeof pattern === 'string' ? pattern.trim() : '') || make(DEFAULT_FILE_NAME);
	return `${base}.json`;
}
