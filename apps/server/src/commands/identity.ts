import { resolveCompositionSecrets } from '../infrastructure/configuration/secrets.js';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { LibraryPublisherRepository } from '../infrastructure/postgres/library-publisher-repository.js';
import { readOperatorJson } from '../infrastructure/configuration/processing-profiles.js';

async function main(): Promise<void> {
  // An explicit administrator-only offline operation. Never exposed to the HTTP application role.
  const [command, path] = process.argv.slice(2);
  if (!command || !path || process.argv.length !== 4)
    throw new Error(
      'Usage: identity <provision|link|principal-active|firm-active|identity-active|library-publisher|library-publisher-status> <private-input.json>',
    );
  const environment = await resolveCompositionSecrets(process.env, 'operator');
  const connectionString = environment.LEGAL_ADMIN_DATABASE_URL;
  if (!connectionString) throw new Error('LEGAL_ADMIN_DATABASE_URL is required.');
  const raw: unknown =
    command === 'library-publisher' || command === 'library-publisher-status'
      ? await readOperatorJson(path)
      : JSON.parse(await readFile(path, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('Expected an operator input object.');
  const input = raw as Record<string, unknown>;
  const string = (key: string): string => {
    const value = input[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing string field: ${key}`);
    return value;
  };
  const boolean = (key: string): boolean => {
    const value = input[key];
    if (typeof value !== 'boolean') throw new Error(`Missing boolean field: ${key}`);
    return value;
  };
  const operator = string('operator');
  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: 'legal-workbench-identity-operator',
  });
  pool.on('error', () => {
    console.error('Operator database connection interrupted.');
    process.exitCode = 1;
  });
  try {
    const repository = new IdentityRepository(pool);
    switch (command) {
      case 'library-publisher-status': {
        const keys = ['operator', 'firmId', 'principalId'];
        if (
          Object.keys(input).length !== keys.length ||
          Object.keys(input).some((key) => !keys.includes(key))
        )
          throw new Error('Invalid publisher status input.');
        console.log(
          JSON.stringify(
            await new LibraryPublisherRepository(pool).inspectPublisher(
              { firmId: string('firmId'), principalId: string('principalId') },
              operator,
            ),
          ),
        );
        return;
      }
      case 'library-publisher': {
        const keys = ['operator', 'firmId', 'principalId', 'active', 'expectedRevision'];
        if (
          Object.keys(input).length !== keys.length ||
          Object.keys(input).some((key) => !keys.includes(key)) ||
          typeof input.expectedRevision !== 'number'
        )
          throw new Error('Invalid publisher input.');
        await new LibraryPublisherRepository(pool).setPublisher(
          {
            firmId: string('firmId'),
            principalId: string('principalId'),
            active: boolean('active'),
            expectedRevision: input.expectedRevision,
          },
          operator,
        );
        break;
      }
      case 'provision':
        await repository.provisionPrincipal(
          {
            id: string('principalId'),
            firmId: string('firmId'),
            displayName: string('displayName'),
            createFirm: boolean('createFirm'),
          },
          operator,
        );
        break;
      case 'link':
        await repository.linkExternalIdentity(
          {
            issuer: string('issuer'),
            subject: string('subject'),
            principalId: string('principalId'),
            firmId: string('firmId'),
          },
          operator,
        );
        break;
      case 'principal-active':
        await repository.setPrincipalActive(string('principalId'), boolean('active'), operator);
        break;
      case 'firm-active':
        await repository.setFirmActive(string('firmId'), boolean('active'), operator);
        break;
      case 'identity-active':
        await repository.setExternalIdentityActive(
          string('issuer'),
          string('subject'),
          boolean('active'),
          operator,
        );
        break;
      default:
        throw new Error('Unknown identity operator command.');
    }
    console.log('Identity operation completed and audited.');
  } catch {
    // Never print DB diagnostics, connection strings, subject mappings or input documents.
    console.error('Identity operation refused or unavailable. No implicit remapping is performed.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
void main().catch(() => {
  console.error('Identity operator input is invalid or unavailable.');
  process.exitCode = 1;
});
