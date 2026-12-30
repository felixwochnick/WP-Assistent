# The agents that have a free command line program, each in its current version.
FROM node:24
RUN npm install -g --no-fund --no-audit @anthropic-ai/claude-code @openai/codex @github/copilot
RUN npm install -g --no-fund --no-audit @google/gemini-cli opencode-ai
RUN npm install -g --no-fund --no-audit cline
USER node
WORKDIR /home/node/project
