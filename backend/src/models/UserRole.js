const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserRole = sequelize.define(
  'UserRole',
  {
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      primaryKey: true,
    },
    role_id: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      primaryKey: true,
    },
    assigned_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    assigned_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'user_roles',
    timestamps: false,
  }
);

module.exports = UserRole;
