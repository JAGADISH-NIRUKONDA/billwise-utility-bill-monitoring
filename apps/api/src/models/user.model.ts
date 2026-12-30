import { Schema, model, models, type Document, type Model } from 'mongoose';

export const USER_ROLES = [
  'super_admin',
  'utility_manager',
  'analytics_manager',
  'finance_manager',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['active', 'inactive'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface IUser {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserDocument extends IUser, Document {}

const userSchema = new Schema<UserDocument>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: USER_ROLES,
        message: 'role must be one of: super_admin, utility_manager, analytics_manager, finance_manager',
      },
      default: 'utility_manager',
    },
    status: {
      type: String,
      enum: {
        values: USER_STATUSES,
        message: 'status must be one of: active, inactive',
      },
      default: 'active',
    },
  },
  {
    timestamps: true,
  }
);

export const User: Model<UserDocument> =
  (models.User as Model<UserDocument>) || model<UserDocument>('User', userSchema);
