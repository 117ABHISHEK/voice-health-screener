export async function generateHealthReport(transcriptHistory) {
  /*
   * Step 5:
   * Transcript → Structured health report
   */

  if (!transcriptHistory || transcriptHistory.length === 0) {
    return {
      status: "INCOMPLETE",
      patientName: "Not Provided",
      chiefComplaint: "Not Provided",
      duration: "Not Provided",
      severity: "Not Provided",
      associatedSymptoms: [],
      summary: "Call ended before enough information was collected.",
      flaggedFollowUp: "No information available.",
    };
  }

  return {
    status: "PENDING",
    message: "AI report generation will be implemented in Step 5.",
  };
}