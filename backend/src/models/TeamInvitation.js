const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TeamInvitation = sequelize.define(
  'TeamInvitation',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    email: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isEmail: true, len: [3, 160] },
    },
    role_id: {
      type: DataTypes.SMALLINT,
      allowNull: false,
    },
    token_hash: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
    },
    invited_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    accepted_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'team_invitations',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = TeamInvitation;
