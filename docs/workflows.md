# Run a workflow

Use Python 3 and complete the [quick start](quickstart.md). Put a workflow-scoped `steel_dev_` key in the root `.env` as `STEEL_AGENT_KEY`.

From the repository root, list the published workflows available to your key:

```sh
npm run agent -- list
```

Open an example for the [hello-world workflow](../examples/hello-world/README.md) or a [custom workflow](../examples/custom-workflow/README.md). Use the workflow ID and version from the list.

Read the run using the returned ID:

```sh
npm run agent -- get --run-id RETURNED_RUN_ID
```

Use the same request ID to retry the same submission. If the run is `pending_approval`, open Workflow Creator to handle the approval, then fetch the run again.

## Read a managed SQLite table

1. Open **Data Designer** and follow **Connect to managed SQLite over HTTPS**. Use the workspace SQL connection to create the table and write the records you want the workflow to read.
2. In **Workflow Creator**, add **Look up data** and choose **Workspace SQL table**. Enter the table name, select the columns by name if needed, and set a limit of 1 to 50 rows.
3. In **Finish**, add an output and choose **Rows** from the lookup step. Save, publish, and start the workflow in **Runner**. A workflow-scoped agent can start the same published version when its key allows that workflow.

The step reads tables belonging to the workspace running the workflow. Use a smaller row limit or fewer columns if the result exceeds 16 KiB. The Creator option appears when the account Runtime supports workspace SQL lookups.
