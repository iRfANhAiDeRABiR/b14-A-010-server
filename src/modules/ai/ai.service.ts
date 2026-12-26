import crypto from 'node:crypto';

import { getEnv } from '../../config/env.js';
import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import {
  detectEmergencyRedFlags,
  EMERGENCY_SAFETY_GUIDANCE,
  generateGeminiHealthGuidance,
  generateOpenRouterHealthGuidance,
  MEDICAL_SAFETY_DISCLAIMER,
  type AiUrgencyLevel,
  type GeminiHealthGuidanceOutput,
  type GeminiHealthGuidanceRequest,
} from '../../utils/gemini.js';
import {
  createDepartmentService,
  type DepartmentServiceDependencies,
} from '../departments/department.service.js';
import type { PublicDoctorDto } from '../doctors/doctor.interface.js';
import { createDoctorService, type DoctorServiceDependencies } from '../doctors/doctor.service.js';
import type { AiChatRequestInput } from './ai.validation.js';

export interface AiRecommendedDepartmentDto {
  id: string;
  name: string;
  slug: string;
  icon: string;
  reason: string;
}

export interface AiChatResponseDto {
  conversationId: string;
  messageId: string;
  reply: string;
  urgency: AiUrgencyLevel;
  isEmergency: boolean;
  safetyGuidance: string | null;
  recommendedDepartment: AiRecommendedDepartmentDto | null;
  recommendedDoctors: PublicDoctorDto[];
  followUpQuestions: string[];
  disclaimer: string;
  createdAt: string;
}

export interface AiProviderConfig {
  openrouterApiKey?: string;
  openrouterModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  clientUrl?: string;
}

export interface AiServiceDependencies {
  departmentServiceDeps?: DepartmentServiceDependencies;
  doctorServiceDeps?: DoctorServiceDependencies;
  generateGuidance?: (params: GeminiHealthGuidanceRequest) => Promise<GeminiHealthGuidanceOutput>;
  generateOpenRouterGuidance?: (
    params: GeminiHealthGuidanceRequest,
  ) => Promise<GeminiHealthGuidanceOutput>;
  getAiConfig?: () => AiProviderConfig;
  getGeminiConfig?: () => { apiKey: string; model: string };
}

export function createAiService(deps: AiServiceDependencies = {}) {
  const departmentService = createDepartmentService(deps.departmentServiceDeps);
  const doctorService = createDoctorService(deps.doctorServiceDeps);
  const generateOpenRouter = deps.generateOpenRouterGuidance ?? generateOpenRouterHealthGuidance;
  const generateGemini = deps.generateGuidance ?? generateGeminiHealthGuidance;

  const resolveProviderConfig = (): AiProviderConfig => {
    if (deps.getAiConfig) {
      return deps.getAiConfig();
    }
    if (deps.getGeminiConfig) {
      const legacy = deps.getGeminiConfig();
      return {
        openrouterApiKey: '',
        openrouterModel: '',
        geminiApiKey: legacy.apiKey,
        geminiModel: legacy.model,
      };
    }
    const env = getEnv();
    return {
      openrouterApiKey: env.openrouterApiKey,
      openrouterModel: env.openrouterModel,
      geminiApiKey: env.geminiApiKey,
      geminiModel: env.geminiModel,
      clientUrl: env.clientUrl,
    };
  };

  return {
    async chat(input: AiChatRequestInput): Promise<AiChatResponseDto> {
      const conversationId =
        input.conversationId?.trim() || `conv_${crypto.randomBytes(6).toString('hex')}`;
      const messageId = `msg_${crypto.randomBytes(6).toString('hex')}`;
      const createdAt = new Date().toISOString();

      // Deterministic emergency red-flag check runs BEFORE any external call or routine routing
      if (detectEmergencyRedFlags(input.message)) {
        return {
          conversationId,
          messageId,
          reply: EMERGENCY_SAFETY_GUIDANCE,
          urgency: 'emergency',
          isEmergency: true,
          safetyGuidance: EMERGENCY_SAFETY_GUIDANCE,
          recommendedDepartment: null,
          recommendedDoctors: [],
          followUpQuestions: [],
          disclaimer: MEDICAL_SAFETY_DISCLAIMER,
          createdAt,
        };
      }

      const activeDepartments = await departmentService.getPublicDepartments();
      const availableDepartmentSlugs = activeDepartments.map((d) => ({
        slug: d.slug,
        name: d.name,
      }));
      const providerConfig = resolveProviderConfig();

      let aiOutput: GeminiHealthGuidanceOutput;

      if (providerConfig.openrouterApiKey?.trim()) {
        aiOutput = await generateOpenRouter({
          apiKey: providerConfig.openrouterApiKey,
          model: providerConfig.openrouterModel || 'nvidia/nemotron-3.5-super-vl:free',
          message: input.message,
          history: input.history,
          language: input.language,
          availableDepartmentSlugs,
          refererUrl: providerConfig.clientUrl,
        });
      } else if (providerConfig.geminiApiKey?.trim()) {
        aiOutput = await generateGemini({
          apiKey: providerConfig.geminiApiKey,
          model: providerConfig.geminiModel || 'gemini-2.5-flash',
          message: input.message,
          history: input.history,
          language: input.language,
          availableDepartmentSlugs,
        });
      } else {
        throw new AppError(
          503,
          'CareSync AI Health Assistant is currently unavailable because AI provider credentials are not configured.',
          ERROR_CODES.SERVICE_UNAVAILABLE,
        );
      }

      const isEmergency = aiOutput.urgency === 'emergency';

      // Never return routine department/doctor booking recommendations during emergencies
      if (isEmergency) {
        return {
          conversationId,
          messageId,
          reply: aiOutput.reply,
          urgency: 'emergency',
          isEmergency: true,
          safetyGuidance: aiOutput.safetyGuidance || EMERGENCY_SAFETY_GUIDANCE,
          recommendedDepartment: null,
          recommendedDoctors: [],
          followUpQuestions: [],
          disclaimer: MEDICAL_SAFETY_DISCLAIMER,
          createdAt,
        };
      }

      // Ground department & specialists strictly against verified active DB records
      let recommendedDepartment: AiRecommendedDepartmentDto | null = null;
      let recommendedDoctors: PublicDoctorDto[] = [];

      if (aiOutput.suggestedDepartmentSlug) {
        const target = aiOutput.suggestedDepartmentSlug.toLowerCase();
        const matchedDept = activeDepartments.find(
          (d) => d.slug.toLowerCase() === target || d.name.toLowerCase() === target,
        );

        if (matchedDept) {
          recommendedDepartment = {
            id: matchedDept.id,
            name: matchedDept.name,
            slug: matchedDept.slug,
            icon: matchedDept.icon,
            reason:
              aiOutput.departmentReason ||
              `Specialists in ${matchedDept.name} evaluate concerns related to this area.`,
          };

          const searchResult = await doctorService.searchDoctors({
            department: matchedDept.slug,
            sort: 'rating',
            page: 1,
            limit: 3,
          });
          recommendedDoctors = searchResult.data.filter((d) => d.isVerified);
        }
      }

      return {
        conversationId,
        messageId,
        reply: aiOutput.reply,
        urgency: aiOutput.urgency,
        isEmergency: false,
        safetyGuidance: aiOutput.safetyGuidance,
        recommendedDepartment,
        recommendedDoctors,
        followUpQuestions: aiOutput.followUpQuestions,
        disclaimer: MEDICAL_SAFETY_DISCLAIMER,
        createdAt,
      };
    },
  };
}
