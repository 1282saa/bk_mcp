#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import axios from 'axios';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Configuration - Allow server to start without API key for initialization
const BIGKINDS_API_KEY = process.env.BIGKINDS_ACCESS_KEY || '';
const BIGKINDS_API_URL = process.env.BIGKINDS_API_URL || 'https://tools.kinds.or.kr';

// BigKinds API Client
class BigKindsClient {
  private apiKey: string;
  private apiUrl: string;

  constructor(apiKey: string, apiUrl: string) {
    this.apiKey = apiKey;
    this.apiUrl = apiUrl;
  }

  private checkApiKey(): void {
    if (!this.apiKey) {
      throw new Error('BigKinds API key is not configured. Please set BIGKINDS_ACCESS_KEY environment variable.');
    }
  }

  async searchNews(query: string, startDate?: string, endDate?: string, providers?: string[]) {
    this.checkApiKey();
    try {
      const response = await axios.post(
        `${this.apiUrl}/api/news/search`,
        {
          access_key: this.apiKey,
          argument: {
            query,
            published_at: {
              from: startDate || '',
              until: endDate || ''
            },
            provider: providers || [],
            category: [],
            byline: '',
            sort: { date: 'desc' },
            return_from: 0,
            return_size: 10,
            fields: ['title', 'content', 'provider', 'category', 'byline', 'published_at', 'url']
          }
        },
        {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000
        }
      );

      if (response.data.return_object?.documents) {
        return response.data.return_object.documents.map((doc: any) => ({
          title: doc.title,
          content: doc.content?.substring(0, 200) + '...',
          provider: doc.provider,
          date: doc.published_at,
          url: doc.url || '#'
        }));
      }
      return [];
    } catch (error) {
      console.error('BigKinds API Error:', error);
      throw new Error('뉴스 검색 중 오류가 발생했습니다.');
    }
  }

  async getIssueRanking(date?: string) {
    this.checkApiKey();
    try {
      const response = await axios.post(
        `${this.apiUrl}/api/issue/ranking`,
        {
          access_key: this.apiKey,
          argument: {
            target_date: date || new Date().toISOString().split('T')[0],
            rank_type: 'daily'
          }
        },
        {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000
        }
      );

      if (response.data.return_object?.issues) {
        return response.data.return_object.issues.slice(0, 10).map((issue: any, idx: number) => ({
          rank: idx + 1,
          keyword: issue.keyword,
          count: issue.count,
          trend: issue.trend || 'stable'
        }));
      }
      return [];
    } catch (error) {
      console.error('Issue Ranking API Error:', error);
      throw new Error('이슈 랭킹 조회 중 오류가 발생했습니다.');
    }
  }

  async getKeywordTrend(keyword: string, period: string = 'daily') {
    this.checkApiKey();
    try {
      const response = await axios.post(
        `${this.apiUrl}/api/trend/keyword`,
        {
          access_key: this.apiKey,
          argument: {
            keyword,
            period_type: period,
            date_from: this.getDateFrom(period),
            date_until: new Date().toISOString().split('T')[0]
          }
        },
        {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000
        }
      );

      if (response.data.return_object?.trend_data) {
        return response.data.return_object.trend_data.map((item: any) => ({
          date: item.date,
          count: item.count,
          sentiment: item.sentiment || 'neutral'
        }));
      }
      return [];
    } catch (error) {
      console.error('Keyword Trend API Error:', error);
      throw new Error('키워드 트렌드 분석 중 오류가 발생했습니다.');
    }
  }

  private getDateFrom(period: string): string {
    const date = new Date();
    switch (period) {
      case 'daily':
        date.setDate(date.getDate() - 7);
        break;
      case 'weekly':
        date.setDate(date.getDate() - 28);
        break;
      case 'monthly':
        date.setMonth(date.getMonth() - 3);
        break;
      default:
        date.setDate(date.getDate() - 7);
    }
    return date.toISOString().split('T')[0];
  }
}

// Create BigKinds client instance
const bigkindsClient = new BigKindsClient(BIGKINDS_API_KEY, BIGKINDS_API_URL);

// Define available tools
const TOOLS: Tool[] = [
  {
    name: 'search_news',
    description: 'Search Korean news articles from BigKinds database',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search keywords'
        },
        startDate: {
          type: 'string',
          description: 'Start date (YYYY-MM-DD)'
        },
        endDate: {
          type: 'string',
          description: 'End date (YYYY-MM-DD)'
        },
        providers: {
          type: 'array',
          items: { type: 'string' },
          description: 'News providers to filter'
        }
      },
      required: ['query']
    }
  },
  {
    name: 'get_issue_ranking',
    description: 'Get trending news issues and hot topics',
    inputSchema: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: 'Target date (YYYY-MM-DD)'
        }
      }
    }
  },
  {
    name: 'get_keyword_trend',
    description: 'Analyze keyword trend over time',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: 'Keyword to analyze'
        },
        period: {
          type: 'string',
          enum: ['daily', 'weekly', 'monthly'],
          description: 'Analysis period'
        }
      },
      required: ['keyword']
    }
  }
];

// Create MCP server
const server = new Server(
  {
    name: 'bigkinds-mcp',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Handle tool listing
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: TOOLS,
  };
});

// Handle tool execution
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    switch (name) {
      case 'search_news': {
        if (!args.query) {
          throw new Error('Query parameter is required');
        }
        const results = await bigkindsClient.searchNews(
          args.query as string,
          args.startDate as string,
          args.endDate as string,
          args.providers as string[]
        );
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2)
            }
          ]
        };
      }

      case 'get_issue_ranking': {
        const results = await bigkindsClient.getIssueRanking(args?.date as string);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2)
            }
          ]
        };
      }

      case 'get_keyword_trend': {
        if (!args.keyword) {
          throw new Error('Keyword parameter is required');
        }
        const results = await bigkindsClient.getKeywordTrend(
          args.keyword as string,
          args.period as string
        );
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2)
            }
          ]
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error instanceof Error ? error.message : 'Unknown error occurred'}`
        }
      ],
      isError: true
    };
  }
});

// Start server with STDIO transport
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Log to stderr to avoid interfering with STDIO protocol
  if (!BIGKINDS_API_KEY) {
    console.error('Warning: BigKinds API key not configured. Server will start but API calls will fail.');
    console.error('Please set BIGKINDS_ACCESS_KEY environment variable to use the tools.');
  } else {
    console.error('BigKinds MCP Server started successfully');
  }
}

main().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});