function HealthReport({ report }) {
  if (!report) {
    return null;
  }

  return (
    <section className="health-report">
      <h2>Health Screening Report</h2>

      <p>
        The structured AI health report will appear here after the call.
      </p>
    </section>
  );
}

export default HealthReport;