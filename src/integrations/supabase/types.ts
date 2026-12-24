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
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      attendance_anomalies: {
        Row: {
          attendance_id: string
          created_at: string
          description: string | null
          detected_at: string
          employee_id: string
          id: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: Database["public"]["Enums"]["anomaly_severity"]
          site_id: string | null
          type: Database["public"]["Enums"]["anomaly_type"]
        }
        Insert: {
          attendance_id: string
          created_at?: string
          description?: string | null
          detected_at?: string
          employee_id: string
          id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["anomaly_severity"]
          site_id?: string | null
          type: Database["public"]["Enums"]["anomaly_type"]
        }
        Update: {
          attendance_id?: string
          created_at?: string
          description?: string | null
          detected_at?: string
          employee_id?: string
          id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["anomaly_severity"]
          site_id?: string | null
          type?: Database["public"]["Enums"]["anomaly_type"]
        }
        Relationships: [
          {
            foreignKeyName: "attendance_anomalies_attendance_id_fkey"
            columns: ["attendance_id"]
            isOneToOne: false
            referencedRelation: "attendances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_anomalies_attendance_id_fkey"
            columns: ["attendance_id"]
            isOneToOne: false
            referencedRelation: "daily_attendance_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_anomalies_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "attendance_anomalies_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_anomalies_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "attendance_anomalies_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_anomalies_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_events: {
        Row: {
          accuracy_m: number | null
          attendance_id: string
          client_event_id: string | null
          confirmed_at: string | null
          created_at: string
          device_recorded_at: string | null
          distance_m: number | null
          employee_id: string
          event_method: string
          event_type: string
          id: string
          is_confirmed: boolean
          latitude: number | null
          longitude: number | null
          metadata: Json
          occurred_at: string
          server_received_at: string
          site_id: string
          synced_at: string | null
        }
        Insert: {
          accuracy_m?: number | null
          attendance_id: string
          client_event_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          device_recorded_at?: string | null
          distance_m?: number | null
          employee_id: string
          event_method?: string
          event_type: string
          id?: string
          is_confirmed?: boolean
          latitude?: number | null
          longitude?: number | null
          metadata?: Json
          occurred_at: string
          server_received_at?: string
          site_id: string
          synced_at?: string | null
        }
        Update: {
          accuracy_m?: number | null
          attendance_id?: string
          client_event_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          device_recorded_at?: string | null
          distance_m?: number | null
          employee_id?: string
          event_method?: string
          event_type?: string
          id?: string
          is_confirmed?: boolean
          latitude?: number | null
          longitude?: number | null
          metadata?: Json
          occurred_at?: string
          server_received_at?: string
          site_id?: string
          synced_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_events_attendance_id_fkey"
            columns: ["attendance_id"]
            isOneToOne: false
            referencedRelation: "attendances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_attendance_id_fkey"
            columns: ["attendance_id"]
            isOneToOne: false
            referencedRelation: "daily_attendance_overview"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "attendance_events_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_events_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      attendances: {
        Row: {
          attendance_date: string
          attendance_source: Database["public"]["Enums"]["attendance_source"]
          attendance_status: string | null
          check_in: string | null
          check_in_accuracy_m: number | null
          check_in_distance_m: number | null
          check_in_latitude: number | null
          check_in_longitude: number | null
          check_in_method: string | null
          check_out: string | null
          check_out_accuracy_m: number | null
          check_out_distance_m: number | null
          check_out_latitude: number | null
          check_out_longitude: number | null
          check_out_method: string | null
          client_event_id: string | null
          client_timestamp: string | null
          created_at: string
          device_recorded_at: string | null
          employee_id: string
          id: string
          is_offline: boolean
          late_minutes: number | null
          monitoring_last_accuracy_m: number | null
          monitoring_last_latitude: number | null
          monitoring_last_longitude: number | null
          monitoring_last_seen_at: string | null
          monitoring_started_at: string | null
          scheduled_end: string | null
          scheduled_start: string | null
          server_received_at: string
          site_id: string
          synced_at: string | null
          updated_at: string
          validated_at: string | null
          validation_method: string | null
          validation_reason: string | null
          validation_status: string | null
        }
        Insert: {
          attendance_date: string
          attendance_source?: Database["public"]["Enums"]["attendance_source"]
          attendance_status?: string | null
          check_in?: string | null
          check_in_accuracy_m?: number | null
          check_in_distance_m?: number | null
          check_in_latitude?: number | null
          check_in_longitude?: number | null
          check_in_method?: string | null
          check_out?: string | null
          check_out_accuracy_m?: number | null
          check_out_distance_m?: number | null
          check_out_latitude?: number | null
          check_out_longitude?: number | null
          check_out_method?: string | null
          client_event_id?: string | null
          client_timestamp?: string | null
          created_at?: string
          device_recorded_at?: string | null
          employee_id: string
          id?: string
          is_offline?: boolean
          late_minutes?: number | null
          monitoring_last_accuracy_m?: number | null
          monitoring_last_latitude?: number | null
          monitoring_last_longitude?: number | null
          monitoring_last_seen_at?: string | null
          monitoring_started_at?: string | null
          scheduled_end?: string | null
          scheduled_start?: string | null
          server_received_at?: string
          site_id: string
          synced_at?: string | null
          updated_at?: string
          validated_at?: string | null
          validation_method?: string | null
          validation_reason?: string | null
          validation_status?: string | null
        }
        Update: {
          attendance_date?: string
          attendance_source?: Database["public"]["Enums"]["attendance_source"]
          attendance_status?: string | null
          check_in?: string | null
          check_in_accuracy_m?: number | null
          check_in_distance_m?: number | null
          check_in_latitude?: number | null
          check_in_longitude?: number | null
          check_in_method?: string | null
          check_out?: string | null
          check_out_accuracy_m?: number | null
          check_out_distance_m?: number | null
          check_out_latitude?: number | null
          check_out_longitude?: number | null
          check_out_method?: string | null
          client_event_id?: string | null
          client_timestamp?: string | null
          created_at?: string
          device_recorded_at?: string | null
          employee_id?: string
          id?: string
          is_offline?: boolean
          late_minutes?: number | null
          monitoring_last_accuracy_m?: number | null
          monitoring_last_latitude?: number | null
          monitoring_last_longitude?: number | null
          monitoring_last_seen_at?: string | null
          monitoring_started_at?: string | null
          scheduled_end?: string | null
          scheduled_start?: string | null
          server_received_at?: string
          site_id?: string
          synced_at?: string | null
          updated_at?: string
          validated_at?: string | null
          validation_method?: string | null
          validation_reason?: string | null
          validation_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "attendances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendances_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_employee_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          new_data: Json | null
          old_data: Json | null
        }
        Insert: {
          action: string
          actor_employee_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
        }
        Update: {
          action?: string
          actor_employee_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_employee_id_fkey"
            columns: ["actor_employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "audit_logs_actor_employee_id_fkey"
            columns: ["actor_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      cities: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      employee_absences: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_id: string
          end_date: string
          id: string
          reason: string | null
          rejection_reason: string | null
          start_date: string
          status: Database["public"]["Enums"]["absence_status"]
          structure_id: string
          type: Database["public"]["Enums"]["absence_type"]
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          employee_id: string
          end_date: string
          id?: string
          reason?: string | null
          rejection_reason?: string | null
          start_date: string
          status?: Database["public"]["Enums"]["absence_status"]
          structure_id: string
          type: Database["public"]["Enums"]["absence_type"]
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          employee_id?: string
          end_date?: string
          id?: string
          reason?: string | null
          rejection_reason?: string | null
          start_date?: string
          status?: Database["public"]["Enums"]["absence_status"]
          structure_id?: string
          type?: Database["public"]["Enums"]["absence_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_absences_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_absences_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_absences_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_absences_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_absences_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_actions: {
        Row: {
          action: string
          created_at: string
          employee_id: string
          id: string
          new_data: Json | null
          old_data: Json | null
          performed_by: string | null
          reason: string | null
        }
        Insert: {
          action: string
          created_at?: string
          employee_id: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          performed_by?: string | null
          reason?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          employee_id?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          performed_by?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_actions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_actions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_actions_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_actions_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_roles: {
        Row: {
          created_at: string
          employee_id: string
          id: string
          role: Database["public"]["Enums"]["employee_role"]
        }
        Insert: {
          created_at?: string
          employee_id: string
          id?: string
          role?: Database["public"]["Enums"]["employee_role"]
        }
        Update: {
          created_at?: string
          employee_id?: string
          id?: string
          role?: Database["public"]["Enums"]["employee_role"]
        }
        Relationships: [
          {
            foreignKeyName: "employee_roles_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_roles_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_sites: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          created_at: string
          employee_id: string
          id: string
          is_active: boolean
          is_responsible: boolean
          site_id: string
          updated_at: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          employee_id: string
          id?: string
          is_active?: boolean
          is_responsible?: boolean
          site_id: string
          updated_at?: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          employee_id?: string
          id?: string
          is_active?: boolean
          is_responsible?: boolean
          site_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_sites_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_sites_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_sites_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employee_sites_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_sites_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      magistere_work_schedules: {
        Row: {
          id: string
          structure_id: string
          name: string
          code: string | null
          work_start: string
          work_end: string
          grace_period_minutes: number
          color: string | null
          description: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          structure_id: string
          name: string
          code?: string | null
          work_start: string
          work_end: string
          grace_period_minutes?: number
          color?: string | null
          description?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          structure_id?: string
          name?: string
          code?: string | null
          work_start?: string
          work_end?: string
          grace_period_minutes?: number
          color?: string | null
          description?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "magistere_work_schedules_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          }
        ]
      }
      employees: {
        Row: {
          account_status: Database["public"]["Enums"]["account_status"]
          approved_at: string | null
          approved_by: string | null
          auth_user_id: string
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          first_name: string
          id: string
          is_active: boolean
          last_name: string
          manager_id: string | null
          phone: string | null
          position_id: string | null
          rejection_reason: string | null
          service_id: string | null
          site_id: string | null
          structure_id: string | null
          updated_at: string
          work_schedule_id: string | null
        }
        Insert: {
          account_status?: Database["public"]["Enums"]["account_status"]
          approved_at?: string | null
          approved_by?: string | null
          auth_user_id: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          first_name: string
          id?: string
          is_active?: boolean
          last_name: string
          manager_id?: string | null
          phone?: string | null
          position_id?: string | null
          rejection_reason?: string | null
          service_id?: string | null
          site_id?: string | null
          structure_id?: string | null
          updated_at?: string
          work_schedule_id?: string | null
        }
        Update: {
          account_status?: Database["public"]["Enums"]["account_status"]
          approved_at?: string | null
          approved_by?: string | null
          auth_user_id?: string
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          first_name?: string
          id?: string
          is_active?: boolean
          last_name?: string
          manager_id?: string | null
          phone?: string | null
          position_id?: string | null
          rejection_reason?: string | null
          service_id?: string | null
          site_id?: string | null
          structure_id?: string | null
          updated_at?: string
          work_schedule_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employees_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "employees_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_position_id_fkey"
            columns: ["position_id"]
            isOneToOne: false
            referencedRelation: "positions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      missions: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          employee_id: string
          end_latitude: number | null
          end_longitude: number | null
          id: string
          location: string | null
          planned_end: string | null
          planned_start: string
          start_latitude: number | null
          start_longitude: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["mission_status"]
          structure_id: string
          title: string
          updated_at: string
          personal_initiative: boolean
          return_expected: boolean | null
          shift_ends_at: string | null
          return_decided_at: string | null
          returned_at: string | null
          report_path: string | null
          report_text: string | null
          report_submitted_at: string | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          employee_id: string
          end_latitude?: number | null
          end_longitude?: number | null
          id?: string
          location?: string | null
          planned_end?: string | null
          planned_start: string
          start_latitude?: number | null
          start_longitude?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["mission_status"]
          structure_id: string
          title: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          employee_id?: string
          end_latitude?: number | null
          end_longitude?: number | null
          id?: string
          location?: string | null
          planned_end?: string | null
          planned_start?: string
          start_latitude?: number | null
          start_longitude?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["mission_status"]
          structure_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "missions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "missions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "missions_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          is_read: boolean
          message: string
          read_at: string | null
          recipient_employee_id: string
          title: string
          type: string
        }
        Insert: {
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          is_read?: boolean
          message: string
          read_at?: string | null
          recipient_employee_id: string
          title: string
          type: string
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          is_read?: boolean
          message?: string
          read_at?: string | null
          recipient_employee_id?: string
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_employee_id_fkey"
            columns: ["recipient_employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "notifications_recipient_employee_id_fkey"
            columns: ["recipient_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      positions: {
        Row: {
          code: string | null
          created_at: string
          id: string
          is_active: boolean
          is_responsible_position: boolean
          name: string
          structure_id: string | null
          updated_at: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_responsible_position?: boolean
          name: string
          structure_id?: string | null
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_responsible_position?: boolean
          name?: string
          structure_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      report_attachments: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          file_url: string | null
          id: string
          mime_type: string | null
          report_id: string
        }
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          report_id: string
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          report_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_attachments_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "reports"
            referencedColumns: ["id"]
          },
        ]
      }
      report_types: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          structure_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          structure_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          structure_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "report_types_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          author_employee_id: string | null
          created_at: string
          description: string | null
          employee_id: string
          file_url: string | null
          forwarded_at: string | null
          forwarded_by: string | null
          id: string
          received_at: string | null
          recipient_employee_id: string | null
          recipient_id: string | null
          report_type_id: string
          site_id: string | null
          status: Database["public"]["Enums"]["report_status"]
          structure_id: string | null
          submitted_at: string
          title: string
          validated_at: string | null
        }
        Insert: {
          author_employee_id?: string | null
          created_at?: string
          description?: string | null
          employee_id: string
          file_url?: string | null
          forwarded_at?: string | null
          forwarded_by?: string | null
          id?: string
          received_at?: string | null
          recipient_employee_id?: string | null
          recipient_id?: string | null
          report_type_id: string
          site_id?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          structure_id?: string | null
          submitted_at?: string
          title: string
          validated_at?: string | null
        }
        Update: {
          author_employee_id?: string | null
          created_at?: string
          description?: string | null
          employee_id?: string
          file_url?: string | null
          forwarded_at?: string | null
          forwarded_by?: string | null
          id?: string
          received_at?: string | null
          recipient_employee_id?: string | null
          recipient_id?: string | null
          report_type_id?: string
          site_id?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          structure_id?: string | null
          submitted_at?: string
          title?: string
          validated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "reports_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_forwarded_by_fkey"
            columns: ["forwarded_by"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "reports_forwarded_by_fkey"
            columns: ["forwarded_by"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "reports_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_report_type_id_fkey"
            columns: ["report_type_id"]
            isOneToOne: false
            referencedRelation: "report_types"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          code: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          structure_id: string
          updated_at: string
        }
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          structure_id: string
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          structure_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "services_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      site_work_schedules: {
        Row: {
          break_end: string | null
          break_start: string | null
          created_at: string
          day_of_week: number
          grace_period_minutes: number
          id: string
          is_working_day: boolean
          site_id: string
          updated_at: string
          work_end: string | null
          work_start: string | null
        }
        Insert: {
          break_end?: string | null
          break_start?: string | null
          created_at?: string
          day_of_week: number
          grace_period_minutes?: number
          id?: string
          is_working_day?: boolean
          site_id: string
          updated_at?: string
          work_end?: string | null
          work_start?: string | null
        }
        Update: {
          break_end?: string | null
          break_start?: string | null
          created_at?: string
          day_of_week?: number
          grace_period_minutes?: number
          id?: string
          is_working_day?: boolean
          site_id?: string
          updated_at?: string
          work_end?: string | null
          work_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_work_schedules_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      sites: {
        Row: {
          address: string | null
          city_id: string
          created_at: string
          gps_required: boolean
          id: string
          is_active: boolean
          latitude: number | null
          location_radius_m: number
          longitude: number | null
          max_gps_accuracy_m: number
          name: string
          offline_attendance_enabled: boolean
          responsible_employee_id: string | null
          structure_id: string
          timezone: string
          type: string
          updated_at: string
          wifi_required: boolean
          wifi_ssid: string | null
          work_end: string
          work_start: string
        }
        Insert: {
          address?: string | null
          city_id: string
          created_at?: string
          gps_required?: boolean
          id?: string
          is_active?: boolean
          latitude?: number | null
          location_radius_m?: number
          longitude?: number | null
          max_gps_accuracy_m?: number
          name: string
          offline_attendance_enabled?: boolean
          responsible_employee_id?: string | null
          structure_id: string
          timezone?: string
          type: string
          updated_at?: string
          wifi_required?: boolean
          wifi_ssid?: string | null
          work_end: string
          work_start: string
        }
        Update: {
          address?: string | null
          city_id?: string
          created_at?: string
          gps_required?: boolean
          id?: string
          is_active?: boolean
          latitude?: number | null
          location_radius_m?: number
          longitude?: number | null
          max_gps_accuracy_m?: number
          name?: string
          offline_attendance_enabled?: boolean
          responsible_employee_id?: string | null
          structure_id?: string
          timezone?: string
          type?: string
          updated_at?: string
          wifi_required?: boolean
          wifi_ssid?: string | null
          work_end?: string
          work_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "sites_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sites_responsible_employee_fk"
            columns: ["responsible_employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "sites_responsible_employee_fk"
            columns: ["responsible_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sites_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      structures: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      daily_attendance_overview: {
        Row: {
          attendance_date: string | null
          attendance_source:
            | Database["public"]["Enums"]["attendance_source"]
            | null
          check_in: string | null
          check_in_accuracy_m: number | null
          check_out: string | null
          employee_id: string | null
          first_name: string | null
          id: string | null
          is_offline: boolean | null
          last_name: string | null
          server_received_at: string | null
          site_id: string | null
          site_name: string | null
          structure_id: string | null
          validated_at: string | null
          validation_status: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "attendances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendances_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_site_overview: {
        Row: {
          account_status: Database["public"]["Enums"]["account_status"] | null
          employee_id: string | null
          first_name: string | null
          is_active: boolean | null
          last_name: string | null
          responsible_employee_id: string | null
          site_id: string | null
          site_name: string | null
          structure_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_sites_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employees_structure_id_fkey"
            columns: ["structure_id"]
            isOneToOne: false
            referencedRelation: "structures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sites_responsible_employee_fk"
            columns: ["responsible_employee_id"]
            isOneToOne: false
            referencedRelation: "employee_site_overview"
            referencedColumns: ["employee_id"]
          },
          {
            foreignKeyName: "sites_responsible_employee_fk"
            columns: ["responsible_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      activate_employee: {
        Args: { p_employee_id: string; p_reason?: string }
        Returns: undefined
      }
      approve_absence: {
        Args: { p_absence_id: string }
        Returns: undefined
      }
      approve_attendance: {
        Args: { p_attendance_id: string }
        Returns: undefined
      }
      approve_registration: {
        Args: {
          p_employee_id: string
          p_position_id?: string
          p_service_id?: string
        }
        Returns: undefined
      }
      assign_employee_site: {
        Args: { p_employee_id: string; p_site_id: string }
        Returns: string
      }
      assign_site_responsible: {
        Args: { p_employee_id: string; p_site_id: string }
        Returns: undefined
      }
      calculate_distance_meters: {
        Args: { p_lat1: number; p_lat2: number; p_lon1: number; p_lon2: number }
        Returns: number
      }
      can_manage_employee: {
        Args: { target_employee_id: string }
        Returns: boolean
      }
      can_manage_site_schedule: {
        Args: { p_site_id: string }
        Returns: boolean
      }
      clock_in: {
        Args: {
          p_accuracy_m: number
          p_client_event_id: string
          p_device_recorded_at: string
          p_latitude: number
          p_longitude: number
          p_occurred_at: string
          p_site_id: string
        }
        Returns: {
          attendance_date: string
          attendance_source: Database["public"]["Enums"]["attendance_source"]
          attendance_status: string | null
          check_in: string | null
          check_in_accuracy_m: number | null
          check_in_distance_m: number | null
          check_in_latitude: number | null
          check_in_longitude: number | null
          check_in_method: string | null
          check_out: string | null
          check_out_accuracy_m: number | null
          check_out_distance_m: number | null
          check_out_latitude: number | null
          check_out_longitude: number | null
          check_out_method: string | null
          client_event_id: string | null
          client_timestamp: string | null
          created_at: string
          device_recorded_at: string | null
          employee_id: string
          id: string
          is_offline: boolean
          late_minutes: number | null
          monitoring_last_accuracy_m: number | null
          monitoring_last_latitude: number | null
          monitoring_last_longitude: number | null
          monitoring_last_seen_at: string | null
          monitoring_started_at: string | null
          scheduled_end: string | null
          scheduled_start: string | null
          server_received_at: string
          site_id: string
          synced_at: string | null
          updated_at: string
          validated_at: string | null
          validation_method: string | null
          validation_reason: string | null
          validation_status: string | null
        }
        SetofOptions: {
          from: "*"
          to: "attendances"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clock_out:
        | {
            Args: {
              p_accuracy?: number
              p_client_event_id?: string
              p_device_recorded_at?: string
              p_latitude?: number
              p_longitude?: number
            }
            Returns: string
          }
        | {
            Args: {
              p_accuracy_m?: number
              p_client_event_id?: string
              p_device_recorded_at?: string
              p_latitude?: number
              p_longitude?: number
              p_occurred_at?: string
            }
            Returns: {
              attendance_date: string
              attendance_source: Database["public"]["Enums"]["attendance_source"]
              attendance_status: string | null
              check_in: string | null
              check_in_accuracy_m: number | null
              check_in_distance_m: number | null
              check_in_latitude: number | null
              check_in_longitude: number | null
              check_in_method: string | null
              check_out: string | null
              check_out_accuracy_m: number | null
              check_out_distance_m: number | null
              check_out_latitude: number | null
              check_out_longitude: number | null
              check_out_method: string | null
              client_event_id: string | null
              client_timestamp: string | null
              created_at: string
              device_recorded_at: string | null
              employee_id: string
              id: string
              is_offline: boolean
              late_minutes: number | null
              monitoring_last_accuracy_m: number | null
              monitoring_last_latitude: number | null
              monitoring_last_longitude: number | null
              monitoring_last_seen_at: string | null
              monitoring_started_at: string | null
              scheduled_end: string | null
              scheduled_start: string | null
              server_received_at: string
              site_id: string
              synced_at: string | null
              updated_at: string
              validated_at: string | null
              validation_method: string | null
              validation_reason: string | null
              validation_status: string | null
            }
            SetofOptions: {
              from: "*"
              to: "attendances"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      complete_mission: {
        Args: {
          p_lat?: number | null
          p_lon?: number | null
          p_mission_id: string
        }
        Returns: undefined
      }
      confirm_site_exit: {
        Args: { p_confirmed_at?: string; p_event_id: string }
        Returns: {
          accuracy_m: number | null
          attendance_id: string
          client_event_id: string | null
          confirmed_at: string | null
          created_at: string
          device_recorded_at: string | null
          distance_m: number | null
          employee_id: string
          event_method: string
          event_type: string
          id: string
          is_confirmed: boolean
          latitude: number | null
          longitude: number | null
          metadata: Json
          occurred_at: string
          server_received_at: string
          site_id: string
          synced_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "attendance_events"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_employee: {
        Args: never
        Returns: {
          account_status: Database["public"]["Enums"]["account_status"]
          approved_at: string | null
          approved_by: string | null
          auth_user_id: string
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          first_name: string
          id: string
          is_active: boolean
          last_name: string
          manager_id: string | null
          phone: string | null
          position_id: string | null
          rejection_reason: string | null
          service_id: string | null
          site_id: string | null
          structure_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_employee_id: { Args: never; Returns: string }
      current_employee_is_active: { Args: never; Returns: boolean }
      current_employee_role: {
        Args: never
        Returns: Database["public"]["Enums"]["employee_role"]
      }
      current_structure_id: { Args: never; Returns: string }
      deactivate_employee: {
        Args: { p_employee_id: string; p_reason?: string }
        Returns: undefined
      }
      employee_belongs_to_current_structure: {
        Args: { p_employee_id: string }
        Returns: boolean
      }
      employee_can_access_site: {
        Args: { p_site_id: string }
        Returns: boolean
      }
      employee_is_active: { Args: { p_employee_id: string }; Returns: boolean }
      employee_is_manager: { Args: { p_employee_id: string }; Returns: boolean }
      find_employee_site_by_gps: {
        Args: { p_accuracy: number; p_latitude: number; p_longitude: number }
        Returns: {
          distance_meters: number
          gps_valid: boolean
          site_id: string
        }[]
      }
      get_admin_dashboard: { Args: { p_date?: string }; Returns: Json }
      get_current_admin: {
        Args: never
        Returns: {
          first_name: string
          id: string
          last_name: string
        }[]
      }
      get_current_employee: {
        Args: never
        Returns: {
          auth_user_id: string
          deactivated_at: string
          first_name: string
          id: string
          is_active: boolean
          last_name: string
          manager_id: string
          phone: string
          position_id: string
          role: Database["public"]["Enums"]["employee_role"]
          service_id: string
          site_id: string
          structure_id: string
        }[]
      }
      get_current_structure_manager: {
        Args: never
        Returns: {
          first_name: string
          id: string
          last_name: string
        }[]
      }
      get_employee_actions: {
        Args: { p_employee_id: string }
        Returns: {
          action: string
          created_at: string
          employee_id: string
          id: string
          new_data: Json | null
          old_data: Json | null
          performed_by: string | null
          reason: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "employee_actions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_inactive_employees: {
        Args: never
        Returns: {
          account_status: Database["public"]["Enums"]["account_status"]
          approved_at: string | null
          approved_by: string | null
          auth_user_id: string
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          first_name: string
          id: string
          is_active: boolean
          last_name: string
          manager_id: string | null
          phone: string | null
          position_id: string | null
          rejection_reason: string | null
          service_id: string | null
          site_id: string | null
          structure_id: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "employees"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_manager_dashboard: { Args: { p_date?: string }; Returns: Json }
      get_my_attendance_site: {
        Args: never
        Returns: {
          gps_required: boolean
          latitude: number
          location_radius_m: number
          longitude: number
          max_gps_accuracy_m: number
          site_id: string
          site_name: string
        }[]
      }
      get_my_work_schedule: {
        Args: { p_date?: string; p_site_id: string }
        Returns: {
          grace_period_minutes: number
          work_end: string
          work_start: string
        }[]
      }
      get_responsible_dashboard: { Args: { p_date?: string }; Returns: Json }
      has_role: {
        Args: { requested_role: Database["public"]["Enums"]["employee_role"] }
        Returns: boolean
      }
      is_admin: { Args: never; Returns: boolean }
      is_employee: { Args: never; Returns: boolean }
      is_manager: { Args: never; Returns: boolean }
      is_manager_of_site: { Args: { p_site_id: string }; Returns: boolean }
      is_site_responsible: { Args: { p_site_id: string }; Returns: boolean }
      log_employee_action: {
        Args: {
          p_action: string
          p_employee_id: string
          p_new_data?: Json
          p_old_data?: Json
          p_reason?: string
        }
        Returns: undefined
      }
      promote_employee_to_manager: {
        Args: { p_employee_id: string }
        Returns: undefined
      }
      record_site_enter: {
        Args: {
          p_accuracy_m?: number
          p_client_event_id?: string
          p_device_recorded_at?: string
          p_latitude: number
          p_longitude: number
          p_occurred_at?: string
        }
        Returns: {
          accuracy_m: number | null
          attendance_id: string
          client_event_id: string | null
          confirmed_at: string | null
          created_at: string
          device_recorded_at: string | null
          distance_m: number | null
          employee_id: string
          event_method: string
          event_type: string
          id: string
          is_confirmed: boolean
          latitude: number | null
          longitude: number | null
          metadata: Json
          occurred_at: string
          server_received_at: string
          site_id: string
          synced_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "attendance_events"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_site_exit: {
        Args: {
          p_accuracy_m?: number
          p_client_event_id?: string
          p_device_recorded_at?: string
          p_latitude: number
          p_longitude: number
          p_occurred_at?: string
        }
        Returns: {
          accuracy_m: number | null
          attendance_id: string
          client_event_id: string | null
          confirmed_at: string | null
          created_at: string
          device_recorded_at: string | null
          distance_m: number | null
          employee_id: string
          event_method: string
          event_type: string
          id: string
          is_confirmed: boolean
          latitude: number | null
          longitude: number | null
          metadata: Json
          occurred_at: string
          server_received_at: string
          site_id: string
          synced_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "attendance_events"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reject_absence: {
        Args: { p_absence_id: string; p_reason: string }
        Returns: undefined
      }
      reject_attendance: {
        Args: { p_attendance_id: string; p_reason: string }
        Returns: undefined
      }
      reject_registration: {
        Args: { p_employee_id: string; p_reason: string }
        Returns: undefined
      }
      remove_employee_site: {
        Args: { p_employee_id: string; p_site_id: string }
        Returns: undefined
      }
      resolve_assigned_sites_by_ip: {
        Args: never
        Returns: {
          site_id: string
          site_name: string
        }[]
      }
      set_employee_role: {
        Args: {
          p_employee_id: string
          p_role: Database["public"]["Enums"]["employee_role"]
        }
        Returns: undefined
      }
      site_belongs_to_current_structure: {
        Args: { p_site_id: string }
        Returns: boolean
      }
      save_staff_sites: { Args: { staff: string; post: string; site_ids: string[]; lead_site: string | null }; Returns: undefined }
      yd_deactivate: { Args: {p_employee_id:string;p_reason:string}; Returns:undefined }
      yd_edit_staff: { Args: {staff:string;post:string;site_ids:string[];lead_site:string|null}; Returns:undefined }
      yaounde_manager_enabled: { Args: never; Returns:boolean }
      is_yaounde_lead: { Args: never; Returns:boolean }
      manage_yaounde: { Args: { op:string; payload:Json }; Returns: Json }
      yaounde_personnel: { Args: never; Returns: Json }
      position_access: { Args: { op: string; payload: Json }; Returns: Json }
      record_mission_event: { Args: { action_name: string; payload: Json }; Returns: string }
      start_mission: {
        Args: {
          p_lat?: number | null
          p_lon?: number | null
          p_mission_id: string
        }
        Returns: undefined
      }
      submit_report: {
        Args: {
          p_description?: string | null
          p_report_type_id: string
          p_title: string
        }
        Returns: string
      }
      sync_offline_attendance: {
        Args: {
          p_accuracy?: number
          p_client_event_id?: string
          p_device_recorded_at?: string
          p_event_type: Database["public"]["Enums"]["attendance_event_type"]
          p_latitude?: number
          p_longitude?: number
        }
        Returns: string
      }
      update_employee: {
        Args: {
          p_employee_id: string
          p_first_name: string
          p_last_name: string
          p_phone: string
          p_position_id: string
          p_reason?: string
          p_service_id: string
          p_structure_id: string
        }
        Returns: undefined
      }
      update_my_profile: {
        Args: { p_first_name: string; p_last_name: string; p_phone: string }
        Returns: undefined
      }
    }
    Enums: {
      absence_status: "pending" | "approved" | "rejected" | "cancelled"
      absence_type:
        | "leave"
        | "authorized_absence"
        | "sick"
        | "mission"
        | "training"
        | "other"
      account_status: "pending" | "active" | "rejected" | "suspended"
      anomaly_severity: "low" | "medium" | "high" | "critical"
      anomaly_type:
        | "late"
        | "out_of_zone"
        | "low_accuracy"
        | "no_gps"
        | "offline"
        | "duplicate"
        | "missing_checkout"
        | "suspicious_time"
      attendance_event_type: "check_in" | "check_out"
      attendance_source: "online" | "offline" | "manual"
      attendance_validation_status:
        | "valid"
        | "late"
        | "out_of_zone"
        | "low_accuracy"
        | "no_gps"
        | "pending_review"
        | "rejected"
      employee_role: "admin" | "manager" | "employee"
      mission_status: "assigned" | "in_progress" | "completed" | "cancelled"
      report_status:
        | "draft"
        | "submitted"
        | "received"
        | "forwarded"
        | "reviewed"
        | "archived"
        | "rejected"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      absence_status: ["pending", "approved", "rejected", "cancelled"],
      absence_type: [
        "leave",
        "authorized_absence",
        "sick",
        "mission",
        "training",
        "other",
      ],
      account_status: ["pending", "active", "rejected", "suspended"],
      anomaly_severity: ["low", "medium", "high", "critical"],
      anomaly_type: [
        "late",
        "out_of_zone",
        "low_accuracy",
        "no_gps",
        "offline",
        "duplicate",
        "missing_checkout",
        "suspicious_time",
      ],
      attendance_event_type: ["check_in", "check_out"],
      attendance_source: ["online", "offline", "manual"],
      attendance_validation_status: [
        "valid",
        "late",
        "out_of_zone",
        "low_accuracy",
        "no_gps",
        "pending_review",
        "rejected",
      ],
      employee_role: ["admin", "manager", "employee"],
      mission_status: ["assigned", "in_progress", "completed", "cancelled"],
      report_status: [
        "draft",
        "submitted",
        "received",
        "forwarded",
        "reviewed",
        "archived",
        "rejected",
      ],
    },
  },
} as const
