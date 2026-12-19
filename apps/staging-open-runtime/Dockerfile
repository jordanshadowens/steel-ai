FROM node:20-alpine
WORKDIR /app
# agentRunExecution.mjs is required at boot (imported by server.mjs).
COPY server.mjs package.json agentWorkflows.mjs agentWorkflowSpecs.json agentRunExecution.mjs qaBoundarySealCheck.mjs ./
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "server.mjs"]
