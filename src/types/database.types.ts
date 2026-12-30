export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      billing_events: {
        Row: {
          event_key: string
          event_type: string
          id: number
          order_id: string | null
          received_at: string
          subscription_key: string | null
        }
        ComputedFields: never
        Insert: {
          event_key: string
          event_type: string
          id?: never
          order_id?: string | null
          received_at?: string
          subscription_key?: string | null
        }
        Update: {
          event_key?: string
          event_type?: string
          id?: never
          order_id?: string | null
          received_at?: string
          subscription_key?: string | null
        }
        Relationships: []
      }
      element_images: {
        Row: {
          created_at: string
          element_id: string
          id: string
          is_cover: boolean
          sort_order: number
          storage_path: string
          thumb_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          element_id: string
          id?: string
          is_cover?: boolean
          sort_order?: number
          storage_path: string
          thumb_path?: string | null
        }
        Update: {
          created_at?: string
          element_id?: string
          id?: string
          is_cover?: boolean
          sort_order?: number
          storage_path?: string
          thumb_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "element_images_element_id_fkey"
            columns: ["element_id"]
            isOneToOne: false
            referencedRelation: "elements"
            referencedColumns: ["id"]
          },
        ]
      }
      elements: {
        Row: {
          created_at: string
          description: string | null
          handle: string
          id: string
          kind: Database["public"]["Enums"]["element_kind"]
          name: string
          owner_id: string
          status: Database["public"]["Enums"]["element_status"]
          trigger_tag: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          handle: string
          id?: string
          kind?: Database["public"]["Enums"]["element_kind"]
          name: string
          owner_id: string
          status?: Database["public"]["Enums"]["element_status"]
          trigger_tag: string
          updated_at?: string
          version?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          handle?: string
          id?: string
          kind?: Database["public"]["Enums"]["element_kind"]
          name?: string
          owner_id?: string
          status?: Database["public"]["Enums"]["element_status"]
          trigger_tag?: string
          updated_at?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "elements_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      generations: {
        Row: {
          air: string | null
          aspect_ratio: string | null
          cost_brl: number | null
          cost_usd: number | null
          created_at: string
          dimensions: string | null
          downloaded_at: string | null
          hidden: boolean
          id: string
          image_path: string | null
          image_url: string | null
          is_favorite: boolean
          media_synced: boolean
          model_key: string
          negative_prompt: string | null
          params: NonNullable<Json>
          project_id: string
          prompt: string
          quality: string | null
          seed: number | null
          status: Database["public"]["Enums"]["generation_status"]
          task_uuid: string | null
          type: Database["public"]["Enums"]["generation_type"]
          updated_at: string
          user_id: string
          video_path: string | null
          video_url: string | null
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          air?: string | null
          aspect_ratio?: string | null
          cost_brl?: number | null
          cost_usd?: number | null
          created_at?: string
          dimensions?: string | null
          downloaded_at?: string | null
          hidden?: boolean
          id?: string
          image_path?: string | null
          image_url?: string | null
          is_favorite?: boolean
          media_synced?: boolean
          model_key: string
          negative_prompt?: string | null
          params?: NonNullable<Json>
          project_id: string
          prompt: string
          quality?: string | null
          seed?: number | null
          status?: Database["public"]["Enums"]["generation_status"]
          task_uuid?: string | null
          type?: Database["public"]["Enums"]["generation_type"]
          updated_at?: string
          user_id: string
          video_path?: string | null
          video_url?: string | null
          viewed_at?: string | null
        }
        Update: {
          air?: string | null
          aspect_ratio?: string | null
          cost_brl?: number | null
          cost_usd?: number | null
          created_at?: string
          dimensions?: string | null
          downloaded_at?: string | null
          hidden?: boolean
          id?: string
          image_path?: string | null
          image_url?: string | null
          is_favorite?: boolean
          media_synced?: boolean
          model_key?: string
          negative_prompt?: string | null
          params?: NonNullable<Json>
          project_id?: string
          prompt?: string
          quality?: string | null
          seed?: number | null
          status?: Database["public"]["Enums"]["generation_status"]
          task_uuid?: string | null
          type?: Database["public"]["Enums"]["generation_type"]
          updated_at?: string
          user_id?: string
          video_path?: string | null
          video_url?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "generations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "project_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "generations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      project_elements: {
        Row: {
          added_at: string
          added_by: string
          element_id: string
          id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by: string
          element_id: string
          id?: string
          project_id: string
        }
        Update: {
          added_at?: string
          added_by?: string
          element_id?: string
          id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_elements_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_elements_element_id_fkey"
            columns: ["element_id"]
            isOneToOne: false
            referencedRelation: "elements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_elements_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "project_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_elements_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_members: {
        Row: {
          id: string
          joined_at: string
          project_id: string
          role: Database["public"]["Enums"]["project_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          joined_at?: string
          project_id: string
          role?: Database["public"]["Enums"]["project_role"]
          user_id: string
        }
        Update: {
          id?: string
          joined_at?: string
          project_id?: string
          role?: Database["public"]["Enums"]["project_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "project_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          archived: boolean
          cover_path: string | null
          created_at: string
          hidden: boolean
          id: string
          is_private: boolean
          name: string
          owner_id: string
          pinned: boolean
          published: boolean
          slug: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          cover_path?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          is_private?: boolean
          name: string
          owner_id: string
          pinned?: boolean
          published?: boolean
          slug?: string | null
          updated_at?: string
        }
        Update: {
          archived?: boolean
          cover_path?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          is_private?: boolean
          name?: string
          owner_id?: string
          pinned?: boolean
          published?: boolean
          slug?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      runware_credentials: {
        Row: {
          balance_usd: number | null
          created_at: string
          id: string
          key_hint: string | null
          last_validated_at: string | null
          secret_id: string | null
          status: Database["public"]["Enums"]["credential_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_usd?: number | null
          created_at?: string
          id?: string
          key_hint?: string | null
          last_validated_at?: string | null
          secret_id?: string | null
          status?: Database["public"]["Enums"]["credential_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          balance_usd?: number | null
          created_at?: string
          id?: string
          key_hint?: string | null
          last_validated_at?: string | null
          secret_id?: string | null
          status?: Database["public"]["Enums"]["credential_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "runware_credentials_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_materials: {
        Row: {
          created_at: string
          id: string
          label: string
          skill_id: string
          sort_order: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label: string
          skill_id: string
          sort_order?: number
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          skill_id?: string
          sort_order?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "skill_materials_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      skills: {
        Row: {
          cover_path: string | null
          created_at: string
          expected_output: string | null
          how_to_use: string | null
          id: string
          name: string
          output_type: Database["public"]["Enums"]["skill_output_type"]
          owner_id: string
          preset_prompt: string | null
          summary: string
          updated_at: string
          when_to_use: string | null
        }
        ComputedFields: never
        Insert: {
          cover_path?: string | null
          created_at?: string
          expected_output?: string | null
          how_to_use?: string | null
          id?: string
          name: string
          output_type?: Database["public"]["Enums"]["skill_output_type"]
          owner_id: string
          preset_prompt?: string | null
          summary: string
          updated_at?: string
          when_to_use?: string | null
        }
        Update: {
          cover_path?: string | null
          created_at?: string
          expected_output?: string | null
          how_to_use?: string | null
          id?: string
          name?: string
          output_type?: Database["public"]["Enums"]["skill_output_type"]
          owner_id?: string
          preset_prompt?: string | null
          summary?: string
          updated_at?: string
          when_to_use?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "skills_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          access_until: string | null
          created_at: string
          customer_id: string | null
          email: string | null
          id: string
          order_id: string | null
          plan: string | null
          revoked_order_ids: string[]
          status: string
          subscription_key: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_until?: string | null
          created_at?: string
          customer_id?: string | null
          email?: string | null
          id?: string
          order_id?: string | null
          plan?: string | null
          revoked_order_ids?: string[]
          status: string
          subscription_key: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_until?: string | null
          created_at?: string
          customer_id?: string | null
          email?: string | null
          id?: string
          order_id?: string | null
          plan?: string | null
          revoked_order_ids?: string[]
          status?: string
          subscription_key?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      uploads: {
        Row: {
          created_at: string
          duration_seconds: number | null
          id: string
          kind: Database["public"]["Enums"]["upload_kind"]
          label: string
          mime_type: string
          owner_id: string
          size_bytes: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          kind: Database["public"]["Enums"]["upload_kind"]
          label: string
          mime_type: string
          owner_id: string
          size_bytes: number
          storage_path: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          kind?: Database["public"]["Enums"]["upload_kind"]
          label?: string
          mime_type?: string
          owner_id?: string
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "uploads_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id: string
          name?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      project_member_directory: {
        Row: {
          avatar_url: string | null
          name: string | null
          project_id: string | null
          role: Database["public"]["Enums"]["project_role"] | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "project_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      project_member_profiles: {
        Row: {
          avatar_url: string | null
          name: string | null
          project_id: string | null
          role: Database["public"]["Enums"]["project_role"] | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "project_summaries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      project_summaries: {
        Row: {
          archived: boolean | null
          cover_path: string | null
          created_at: string | null
          effective_cover_path: string | null
          element_count: number | null
          generation_count: number | null
          hidden: boolean | null
          id: string | null
          is_private: boolean | null
          name: string | null
          owner_id: string | null
          pinned: boolean | null
          published: boolean | null
          slug: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          archived?: boolean | null
          cover_path?: string | null
          created_at?: string | null
          effective_cover_path?: never
          element_count?: never
          generation_count?: never
          hidden?: boolean | null
          id?: string | null
          is_private?: boolean | null
          name?: string | null
          owner_id?: string | null
          pinned?: boolean | null
          published?: boolean | null
          slug?: string | null
          updated_at?: string | null
        }
        Update: {
          archived?: boolean | null
          cover_path?: string | null
          created_at?: string | null
          effective_cover_path?: never
          element_count?: never
          generation_count?: never
          hidden?: boolean | null
          id?: string | null
          is_private?: boolean | null
          name?: string | null
          owner_id?: string | null
          pinned?: boolean | null
          published?: boolean | null
          slug?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      can_manage_project: { Args: { p_project_id: string }; Returns: boolean }
      can_see_element: { Args: { p_element_id: string }; Returns: boolean }
      is_project_member: { Args: { p_project_id: string }; Returns: boolean }
      is_project_owner: { Args: { p_project_id: string }; Returns: boolean }
      is_project_public: { Args: { p_project_id: string }; Returns: boolean }
      owns_element: { Args: { p_element_id: string }; Returns: boolean }
      owns_skill: { Args: { p_skill_id: string }; Returns: boolean }
      read_runware_key: { Args: { p_user_id: string }; Returns: string }
      save_runware_key: {
        Args: { p_key: string; p_key_hint?: string; p_user_id: string }
        Returns: string
      }
      shares_project_with: { Args: { p_user_id: string }; Returns: boolean }
    }
    Enums: {
      credential_status: "active" | "invalid" | "disabled"
      element_kind: "personagem" | "local" | "adereco"
      element_status: "Sem status" | "andamento" | "aprovado" | "Precisa de revisão" | "Rejeitado"
      generation_status: "generating" | "ready" | "failed"
      generation_type: "image" | "video"
      project_role: "owner" | "member"
      skill_output_type: "image" | "video"
      upload_kind: "image" | "video" | "audio"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      credential_status: ["active", "invalid", "disabled"],
      element_kind: ["personagem", "local", "adereco"],
      element_status: ["Sem status", "andamento", "aprovado", "Precisa de revisão", "Rejeitado"],
      generation_status: ["generating", "ready", "failed"],
      generation_type: ["image", "video"],
      project_role: ["owner", "member"],
      skill_output_type: ["image", "video"],
    },
  },
} as const
