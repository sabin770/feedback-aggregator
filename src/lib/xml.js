import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';

// --- Expected shape ---
// <feedback>
//   <entry>
//     <question>How do I export my data to CSV?</question>
//     <source>email</source>        <!-- optional -->
//   </entry>
//   ...
// </feedback>

const parser = new XMLParser({
  ignoreAttributes: true,
  trimValues: true,
});

export class XmlValidationError extends Error {}

export function parseFeedbackXml(xmlString) {
  let parsed;
  try {
    parsed = parser.parse(xmlString, true);
  } catch (err) {
    throw new XmlValidationError('The file is not well-formed XML.');
  }

  const root = parsed?.feedback;
  if (!root) {
    throw new XmlValidationError(
      'Expected a root <feedback> element containing one or more <entry> elements.'
    );
  }

  let entries = root.entry;
  if (entries == null) {
    throw new XmlValidationError(
      'No <entry> elements were found inside <feedback>.'
    );
  }
  if (!Array.isArray(entries)) entries = [entries];

  const result = [];
  entries.forEach((entry, i) => {
    const question =
      typeof entry === 'object' ? entry.question : undefined;
    const text = typeof question === 'string' ? question.trim() : '';
    if (!text) {
      throw new XmlValidationError(
        `Entry ${i + 1} is missing a <question> value.`
      );
    }
    const source =
      typeof entry === 'object' && typeof entry.source === 'string'
        ? entry.source.trim()
        : null;
    result.push({ text, source });
  });

  if (result.length === 0) {
    throw new XmlValidationError('The file contained no usable entries.');
  }

  return result;
}

// Groups near-identical wording ("How do I export data?" / "how do i export data")
// under one bucket so the summary counts them together.
export function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Collapses insignificant whitespace between tags before hashing, so two
// submissions of the same content with different formatting are still
// recognized as duplicates.
export function hashNormalizedXml(xmlString) {
  const normalized = xmlString
    .replace(/>\s+</g, '><')
    .trim();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}
