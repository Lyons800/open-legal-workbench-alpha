/** Manual release compositions require their exact isolated operating-system adapter. */
export function assertReleaseProfile(environment: NodeJS.ProcessEnv): void {
  if (environment.LEGAL_RELEASE_PROFILE === undefined) return;
  if (
    !(
      (environment.LEGAL_RELEASE_PROFILE === 'native-manual-v1' &&
        environment.LEGAL_PARSER_PROFILE === 'linux-bubblewrap-v1') ||
      (environment.LEGAL_RELEASE_PROFILE === 'container-manual-v1' &&
        environment.LEGAL_PARSER_PROFILE === 'linux-container-bubblewrap-v1')
    ) ||
    environment.LEGAL_DEVELOPMENT_MODE !== undefined ||
    environment.LEGAL_ASSESSMENT_EXECUTION !== undefined ||
    environment.LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED !== undefined ||
    environment.LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED !== undefined ||
    environment.LEGAL_PROCESSOR_CONFIG_FILE !== undefined ||
    environment.LEGAL_EXPERIMENTAL_CANDIDATES !== undefined ||
    environment.LEGAL_CANDIDATE_CONFIG_FILE !== undefined ||
    environment.LEGAL_ADMIN_DATABASE_URL !== undefined ||
    environment.LEGAL_ADMIN_DATABASE_URL_FILE !== undefined ||
    Object.keys(environment).some((key) => /^LEGAL_MODEL_/.test(key))
  )
    throw new Error('The release supports only an exact isolated manual profile.');
}
